import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './modules/AuthModule';
import { DatabaseModule } from './modules/DatabaseModule';
import { MeetEngagementModule } from './modules/MeetEngagementModule';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseModule,
    AuthModule,
    MeetEngagementModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
