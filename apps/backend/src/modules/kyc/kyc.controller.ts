import { PublicApi } from '../../common/gateway-access';
import { Throttle } from '@nestjs/throttler';
import { SecureFilesService, uploadLimits } from '../files/secure-files.service';
import { BadRequestException, Body, Controller, Post, UseInterceptors, UploadedFiles } from '@nestjs/common';
import { AnyFilesInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { KycService } from './kyc.service';

@Controller(['kyc', 'cash-kyc'])
export class KycController {
  constructor(private readonly kyc: KycService, private readonly privateFiles: SecureFilesService) {}

  @Post('submissions')
  @PublicApi()
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @UseInterceptors(AnyFilesInterceptor({ storage: memoryStorage(), limits: uploadLimits }))
  async submit(@Body() body: any, @UploadedFiles() files?: Express.Multer.File[]) {
    if (!['individual', 'business', 'company', 'corporate'].includes(body.applicantType) || typeof body.applicantName !== 'string' || !body.applicantName.trim() || body.applicantName.length > 200 || (body.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) || (body.phone && (typeof body.phone !== 'string' || body.phone.length > 40))) throw new BadRequestException('Invalid applicant details');
    let payload: Record<string, unknown>;
    try { payload = typeof body.payload === 'string' ? JSON.parse(body.payload) : body.payload; } catch { throw new BadRequestException('Invalid application details'); }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || JSON.stringify(payload).length > 128 * 1024) throw new BadRequestException('Invalid application details');
    if (!files?.length) throw new BadRequestException('Attach your verification documents');
    const prepared = [];
    for (const file of files) {
      if (!/^[a-zA-Z0-9_-]{1,80}$/.test(file.fieldname)) throw new BadRequestException('Invalid document field');
      prepared.push({ ...(await this.privateFiles.prepare(file, 'kyc', undefined, true)), documentType: file.fieldname });
    }
    const submission = await this.kyc.submit({ applicantType: body.applicantType, applicantName: body.applicantName.trim(), email: body.email, phone: body.phone, payload }, prepared);
    return { id: submission.id, status: 'PENDING', createdAt: submission.createdAt };
  }

}
