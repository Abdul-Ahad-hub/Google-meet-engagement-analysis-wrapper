import { IsEmail, IsOptional, IsString, Length } from 'class-validator';

export class RequestOtpDto {
  @IsEmail()
  email!: string;

  @IsOptional()
  @IsString()
  name?: string | null;
}

export class VerifyOtpDto {
  @IsEmail()
  email!: string;

  @IsString()
  @Length(6, 6, { message: 'Verification code must be 6 digits' })
  code!: string;
}
