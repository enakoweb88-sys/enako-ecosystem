import { MailService } from '../mail/mail.service';
import { BadRequestException, ForbiddenException, Body, Controller, Get, NotFoundException, Param, Patch, Query, Res, UseGuards, ServiceUnavailableException } from '@nestjs/common';
import { Response } from 'express';
import { CurrentUser } from '../../common/current-user.decorator';
import { CashPrincipal, RequireCashPermission } from './cash-access';
import { CashAccessGuard } from './cash-access.guard';
import { CashFilesService } from './cash-files.service';
import { PrismaService } from '../prisma/prisma.service';
import { ConfigService } from '@nestjs/config';
import { createClient } from '@supabase/supabase-js';
import { legacyKycObjectPath } from '../kyc/legacy-kyc-storage';
import { SecureFilesService } from '../files/secure-files.service';

@Controller('cash-collections/documents')
@UseGuards(CashAccessGuard)
export class CashPrivateFilesController {
  constructor(private readonly files: CashFilesService) {}
  @Get(':id') @RequireCashPermission('records.read') async read(@Param('id') id: string, @CurrentUser() user: CashPrincipal, @Res() response: Response) { this.files.respond(response, await this.files.read(id, user)); }
}

@Controller('cash-kyc/submissions')
export class CashKycController {
  constructor(private readonly mail: MailService, private readonly prisma: PrismaService, private readonly privateFiles: SecureFilesService, private readonly config: ConfigService) {}
  @Get() @UseGuards(CashAccessGuard) @RequireCashPermission('kyc.manage')
  list(@Query('status') status?: string) {
    if (status && !['PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED'].includes(status)) throw new BadRequestException('Invalid Cash KYC status');
    return this.prisma.cashKycSubmission.findMany({ where: status ? { status } : {}, orderBy: { createdAt: 'desc' }, take: 100 });
  }

  @Get('client-submissions') @UseGuards(CashAccessGuard) @RequireCashPermission('kyc.manage')
  async listClientSubmissions(@Query('status') status?: string) {
    if (status && !['PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED'].includes(status)) throw new BadRequestException('Invalid KYC status');
    const rows = await this.prisma.kycSubmission.findMany({ where: status ? { status: status as any } : {}, orderBy: { createdAt: 'desc' }, take: 100, select: { id: true, applicantType: true, applicantName: true, email: true, phone: true, payload: true, status: true, rejectionReason: true, createdAt: true, updatedAt: true, documents: { select: { id: true, documentType: true, fileName: true, mimeType: true } } } });
    const legacy = await this.list(status);
    const clients = rows.map(row => ({ ...row, origin: 'cash', documents: row.documents.map(document => ({ ...document, fileUrl: `/api/v1/cash-kyc/submissions/client-submissions/${row.id}/documents/${document.id}/file` })) }));
    return [...clients, ...legacy.map(row => ({ ...row, origin: 'legacy' }))]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  @Get('client-submissions/:submissionId/documents/:documentId/file') @UseGuards(CashAccessGuard) @RequireCashPermission('kyc.manage')
  async documentFile(@Param('submissionId') submissionId: string, @Param('documentId') documentId: string, @CurrentUser() user: CashPrincipal, @Res() response: Response) {
    if (user?.app !== 'cash' || !['ceo', 'administrator'].includes(user.cashLevel)) throw new ForbiddenException('OTC review permission required');
    const document = await this.prisma.kycDocument.findFirst({ where: { id: documentId, submissionId }, select: { id: true, fileUrl: true, fileName: true, mimeType: true } });
    if (!document?.fileUrl) throw new NotFoundException('KYC document unavailable');
    if (document.fileUrl.startsWith('/api/v1/files/private/')) {
      const id = /^\/api\/v1\/files\/private\/([a-zA-Z0-9-]+)$/.exec(document.fileUrl)?.[1];
      if (!id) throw new NotFoundException('KYC document unavailable');
      this.privateFiles.respond(response, await this.privateFiles.read(id, { ...user, role: '' }, { scope: 'kyc', parentId: submissionId }, true)); return;
    }
    const storageUrl = this.config.get<string>('SUPABASE_URL'); const storageKey = this.config.get<string>('SUPABASE_SERVICE_ROLE_KEY') || this.config.get<string>('SUPABASE_ANON_KEY');
    if (!storageUrl || !storageKey) throw new ServiceUnavailableException('KYC document storage is not configured');
    const path = legacyKycObjectPath(document.fileUrl, storageUrl);
    try {
      const { data, error } = await createClient(storageUrl, storageKey, { auth: { persistSession: false } }).storage.from('kyc-documents').download(path);
      if (error || !data) throw new Error('Storage download failed');
      this.privateFiles.respond(response, { data: Buffer.from(await data.arrayBuffer()), fileName: document.fileName, mimeType: document.mimeType || 'application/octet-stream' });
    } catch { throw new ServiceUnavailableException('KYC document could not be retrieved from the existing storage bucket'); }
  }
  @Patch('client-submissions/:id/review') @UseGuards(CashAccessGuard) @RequireCashPermission('kyc.manage')
  async reviewClient(@Param('id') id: string, @Body() body: { status: string; rejectionReason?: string }, @CurrentUser() user: CashPrincipal) {
    const status = body?.status;
    const reason = typeof body?.rejectionReason === 'string' ? body.rejectionReason.trim() : '';
    if ((status !== 'APPROVED' && status !== 'REJECTED' && status !== 'UNDER_REVIEW') ||
        (status === 'REJECTED' && (!reason || reason.length > 2000))) throw new BadRequestException('Invalid review decision');
    const item = await this.prisma.$transaction(async tx => {
      const current = await tx.kycSubmission.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Submission not found');
      if (current.status === status) return null;
      if (current.status === 'APPROVED') throw new BadRequestException('Approved KYC is read-only');
      if (status === 'APPROVED' && current.email?.trim().toLowerCase() === user.email.toLowerCase()) throw new BadRequestException('You cannot approve your own KYC');
      const now = new Date();
      const result = await tx.kycSubmission.updateMany({ where: { id, status: current.status }, data: {
        status, reviewedAt: now, approvedAt: status === 'APPROVED' ? now : null,
        rejectionReason: status === 'REJECTED' ? reason : null,
      } });
      if (result.count !== 1) throw new BadRequestException('Review changed. Reload the submission.');
      if (status === 'APPROVED') {
        const details = current.payload as Record<string, unknown>;
        await tx.cashClient.upsert({ where: { id: 'C-KYC-' + id }, update: {}, create: {
          id: 'C-KYC-' + id, name: current.applicantName, email: current.email, phone: current.phone,
          address: String(details?.address || details?.residentialAddress || 'Not provided').slice(0, 300),
          region: String(details?.country || 'Not provided').slice(0, 100),
        } });
      }
      await tx.cashAuditLog.create({ data: { actorId: user.sub, action: 'CASH_KYC_REVIEWED', entity: 'kyc', entityId: id, metadata: { status } } });
      return current;
    });
    if (item?.email && status !== 'UNDER_REVIEW') {
      const notification = status === 'APPROVED' ? this.mail.sendKycApproved(item.email, item.applicantName)
        : this.mail.sendKycRejected(item.email, item.applicantName, reason);
      void notification.catch(() => console.error('KYC decision notification failed', id));
    }
    return { id, status };
  }

  @Patch(':id/review') @UseGuards(CashAccessGuard) @RequireCashPermission('kyc.manage')
  async review(@Param('id') id: string, @Body() body: { status: string; rejectionReason?: string }, @CurrentUser() user: CashPrincipal) {
    if (!['UNDER_REVIEW', 'APPROVED', 'REJECTED'].includes(body.status) || (body.rejectionReason !== undefined && (typeof body.rejectionReason !== 'string' || body.rejectionReason.length > 2000))) throw new BadRequestException('Invalid Cash KYC review');
    return this.prisma.$transaction(async tx => {
      const item = await tx.cashKycSubmission.findUnique({ where: { id } }); if (!item) throw new NotFoundException('Cash KYC submission not found');
      if (item.status === body.status) return item;
      if (item.status === 'APPROVED') throw new BadRequestException('Approved Cash KYC is immutable');
      const updated = await tx.cashKycSubmission.update({ where: { id, status: item.status }, data: { status: body.status, rejectionReason: body.status === 'REJECTED' ? body.rejectionReason : null, reviewedAt: new Date(), reviewedById: user.sub } });
      if (body.status === 'APPROVED') {
        const details = item.payload as Record<string, unknown>;
        await tx.cashClient.upsert({ where: { id: 'C-KYC-' + item.id }, update: {}, create: { id: 'C-KYC-' + item.id, name: item.applicantName, address: String(details?.address || details?.residentialAddress || 'Not provided').slice(0, 300), email: item.email, phone: item.phone, region: typeof details?.country === 'string' ? details.country.slice(0, 100) : 'Not provided' } });
      }
      await tx.cashAuditLog.create({ data: { actorId: user.sub, action: 'CASH_KYC_REVIEWED', entity: 'cash_kyc', entityId: id, metadata: { status: body.status } } }); return updated;
    });
  }
}
