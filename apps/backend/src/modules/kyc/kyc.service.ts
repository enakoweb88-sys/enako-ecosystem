import { createHash } from 'crypto';
import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';

@Injectable()
export class KycService {
  private readonly logger = new Logger(KycService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailService: MailService,
  ) {}

  async submit(body: {
    applicantType: string;
    applicantName: string;
    email?: string;
    phone?: string;
    payload: Record<string, unknown>;
    documents?: Array<{ documentType: string; fileName: string; fileUrl: string; mimeType?: string }>;
  }, prepared: Array<any> = []) {

    // Keep the receipt opaque. The unique audit key serializes simultaneous retries.
    const fingerprint = createHash('sha256').update(JSON.stringify([
      body.applicantType, body.applicantName, body.email, body.phone,
      Object.entries(body.payload).sort(([a], [b]) => a.localeCompare(b)),
      prepared.map(file => [file.documentType, file.sha256]).sort(),
    ])).digest('hex');
    const key = 'kyc-' + fingerprint;
    const receipt = async () => {
      const audit = await this.prisma.cashAuditLog.findUnique({ where: { id: key } });
      return audit?.entityId ? this.prisma.kycSubmission.findUnique({ where: { id: audit.entityId } }) : null;
    };
    const existing = await receipt();
    if (existing) return existing;
    let submission;
    try {
      submission = await this.prisma.$transaction(async tx => {
        const created = await tx.kycSubmission.create({
          data: {
            applicantType: body.applicantType,
            applicantName: body.applicantName,
            email: body.email,
            phone: body.phone,
            payload: body.payload as any,
            documents: prepared.length ? { create: prepared.map(file => ({ documentType: file.documentType, fileName: file.fileName, mimeType: file.mimeType, fileUrl: '/api/v1/files/private/' + file.id })) } : undefined,
          },
          include: { documents: true },
        });

        for (const file of prepared) { const { documentType, ...data } = file; await tx.secureFile.create({ data: { ...data, parentId: created.id, expiresAt: null } }); }
        await tx.cashAuditLog.create({ data: { id: key, action: 'KYC_SUBMITTED', entity: 'kyc', entityId: created.id } });
        return created;
      });

    } catch (error: any) {
      if (error?.code === 'P2002') {
        const committed = await receipt();
        if (committed) return committed;
      }
      throw error;
    }

    // Dispatch confirmation email to applicant via Resend (kyc@mail.enakoos.com)
    if (body.email) {
      this.mailService
        .sendKycSubmissionReceived(body.email, body.applicantName, submission.id)
        .catch((err) => {
          this.logger.error(`Failed to send KYC confirmation email to ${body.email}: ${err?.message}`);
        });
    }

    return submission;
  }

}
