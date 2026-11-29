import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EmailOtp } from '../entities/EmailOtp';
import { AuthController } from '../endpoints/AuthController';
import { BrevoMailService } from '../services/BrevoMailService';
import { AuthService } from '../services/AuthService';
import { GoogleAuthGuard } from '../common/guards/GoogleAuthGuard';

@Module({
  imports: [TypeOrmModule.forFeature([EmailOtp])],
  controllers: [AuthController],
  providers: [BrevoMailService, AuthService, GoogleAuthGuard],
  exports: [AuthService, GoogleAuthGuard],
})
export class AuthModule {}
