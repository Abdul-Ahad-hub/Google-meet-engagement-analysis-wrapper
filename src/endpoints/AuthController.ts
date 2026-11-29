import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { RequestOtpDto, VerifyOtpDto } from '../dtos/AuthDtos';
import { AuthService } from '../services/AuthService';
import { AuthenticatedUser, GoogleAuthGuard } from '../common/guards/GoogleAuthGuard';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('request-otp')
  @HttpCode(HttpStatus.OK)
  async requestOtp(@Body() dto: RequestOtpDto) {
    return this.authService.requestOtp(dto.email, dto.name);
  }

  @Post('verify-otp')
  @HttpCode(HttpStatus.OK)
  async verifyOtp(@Body() dto: VerifyOtpDto) {
    return this.authService.verifyOtp(dto.email, dto.code);
  }

  @Get('me')
  @UseGuards(GoogleAuthGuard)
  me(@Req() req: { user?: AuthenticatedUser }) {
    if (!req.user?.email) {
      throw new UnauthorizedException('Authentication required');
    }
    return {
      email: req.user.email,
      name: req.user.name || req.user.email.split('@')[0],
      sub: req.user.sub,
    };
  }
}
