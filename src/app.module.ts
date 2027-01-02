import {
  BadRequestException,
  Logger,
  Module,
  ValidationPipe,
} from '@nestjs/common';
import {
  APP_FILTER,
  APP_GUARD,
  APP_INTERCEPTOR,
  APP_PIPE,
  Reflector,
} from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { BullModule } from '@nestjs/bullmq';
import { ScheduleModule } from '@nestjs/schedule';
import { PersonalDataModule } from './personal-data/personal-data.module';
import { ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { HttpExceptionFilter } from './common/http-exception.filter';
import { ResponseInterceptor } from './common/response.interceptor';
import { RequestInterceptor } from './common/request.interceptor';
import { LoggingModule } from './logging/logging.module';
import { DatabaseModule } from './database/database.module';
import { configuration, type AppConfig } from './config/configuration';
import { AppUtilities } from './common/app.utilities';
import { DocumentUploadInterceptor } from './common/document-upload.interceptor';
import { AppCacheModule } from './cache/app-cache.module';
import { PrismaService } from './database/prisma.service';
import { AuthGuard } from './auth/auth.guard';
import { ScopesGuard } from './auth/scopes.guard';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { AuthFlowService } from './auth/auth-flow.service';
import { AuthTokenStore } from './auth/auth-token.store';
import { OAuth2Client } from 'google-auth-library';
import { MessageQueueService } from './messaging/message-queue.service';
import { LOGIN_RATE_LIMIT, LOGIN_RATE_TTL_MS } from './auth/auth.constants';
import { MessagingModule } from './messaging/messaging.module';
import { MemberController } from './members/member.controller';
import { ChildrenController } from './children/children.controller';
import { ChildrenAdminController } from './children/children-admin.controller';
import { ChildrenService } from './children/children.service';
import { SpousesController } from './spouses/spouses.controller';
import { SpousesService } from './spouses/spouses.service';
import { ChildrenAdminService } from './children/children-admin.service';
import { ChildInviteService } from './children/child-invite.service';
import { SafetyController } from './safety/safety.controller';
import { SafetyService } from './safety/safety.service';
import { MemberService } from './members/member.service';
import { AuditModule } from './audit/audit.module';
import { AuditService } from './audit/audit.service';
import { AuditInterceptor } from './audit/audit.interceptor';
import { AccessController } from './access/access.controller';
import { AccessService } from './access/access.service';
import { GroupsModule } from './groups/groups.module';
import { FellowshipsModule } from './fellowships/fellowships.module';
import { DepartmentsController } from './departments/departments.controller';
import { DepartmentWallController } from './departments/department-wall.controller';
import { DepartmentWallService } from './departments/department-wall.service';
import { DepartmentsService } from './departments/departments.service';
import { NewsletterModule } from './newsletter/newsletter.module';
import { NotificationsModule } from './notifications/notifications.module';
import { HealthModule } from './health/health.module';
import { ContentController } from './content/content.controller';
import { ContentService } from './content/content.service';
import { UploadController } from './uploads/upload.controller';
import { UploadService } from './uploads/upload.service';
import { BibleController } from './bible/bible.controller';
import { BibleService } from './bible/bible.service';
import { CounsellingController } from './counselling/counselling.controller';
import { PrayerController } from './prayer/prayer.controller';
import { HelpBankController } from './help-bank/help-bank.controller';
import { DashboardController } from './dashboard/dashboard.controller';
import { QuizController } from './quizzes/quiz.controller';
import { QuizService } from './quizzes/quiz.service';
import { DashboardService } from './dashboard/dashboard.service';
import { HelpBankService } from './help-bank/help-bank.service';
import { PrayerService } from './prayer/prayer.service';
import { CounsellingService } from './counselling/counselling.service';
import { TestimoniesController } from './testimonies/testimonies.controller';
import { TestimoniesService } from './testimonies/testimonies.service';
import {
  RecognitionFeedbackController,
  FeedbackController,
} from './recognition-feedback/recognition-feedback.controller';
import { RecognitionFeedbackService } from './recognition-feedback/recognition-feedback.service';
import { FeedModule } from './feed/feed.module';
import { DevotionalsController } from './devotionals/devotionals.controller';
import { DevotionalsService } from './devotionals/devotionals.service';
import { DeclarationsController } from './declarations/declarations.controller';
import { DeclarationsService } from './declarations/declarations.service';
import { HymnsController } from './hymns/hymns.controller';
import { HymnsService } from './hymns/hymns.service';
import { HomepageSettingsController } from './homepage/homepage-settings.controller';
import { HomepageSettingsService } from './homepage/homepage-settings.service';
import { ShareImageService } from './homepage/share-image.service';
import { MemberEmailsService } from './member-emails/member-emails.service';
import { SignupRemindersService } from './auth/signup-reminders.service';
import { NewcomerThanksService } from './newcomers/newcomer-thanks.service';
import {
  MemberEmailSettingsController,
  MemberEmailsController,
} from './member-emails/member-emails.controller';
import { LivestreamSettingsController } from './livestream/livestream-settings.controller';
import { ChurchSettingsController } from './church-settings/church-settings.controller';
import { GroupWallController } from './groups/group-wall.controller';
import {
  AccountInvitesController,
  NewcomersController,
} from './newcomers/newcomers.controller';
import { NewcomersService } from './newcomers/newcomers.service';
import { AccountInvitesService } from './newcomers/account-invites.service';
import { GroupWallService } from './groups/group-wall.service';
import { ChurchProfileService } from './church-settings/church-profile.service';
import { ChurchSettingsService } from './church-settings/church-settings.service';
import { CalendarController } from './calendar/calendar.controller';
import { RostersController } from './rosters/rosters.controller';
import { TeamHelpersController } from './teams/team-helpers.controller';
import { TeamHelpersService } from './teams/team-helpers.service';
import { RostersService } from './rosters/rosters.service';
import { CalendarService } from './calendar/calendar.service';
import { TriviaController } from './trivia/trivia.controller';
import { ClassQuizzesController } from './class-quizzes/class-quizzes.controller';
import { ClassQuizzesService } from './class-quizzes/class-quizzes.service';
import { QuestionBankController } from './question-bank/question-bank.controller';
import { QuestionBankService } from './question-bank/question-bank.service';
import { TriviaService } from './trivia/trivia.service';
import { GivingController } from './giving/giving.controller';
import { GivingService } from './giving/giving.service';
import { LivestreamSettingsService } from './livestream/livestream-settings.service';
import { BulletinController } from './bulletins/bulletin.controller';
import { BulletinService } from './bulletins/bulletin.service';
import { ObjectStorage } from './storage/object-storage';
import { TelemetryController } from './telemetry/telemetry.controller';
import { TelemetryLifecycle } from './telemetry/telemetry-lifecycle';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, load: [configuration] }),
    JwtModule.register({}),
    ThrottlerModule.forRoot([
      { ttl: LOGIN_RATE_TTL_MS, limit: LOGIN_RATE_LIMIT },
    ]),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfig, true>) => ({
        connection: { url: config.get('redis.url', { infer: true }) },
      }),
    }),
    ScheduleModule.forRoot(),
    AppCacheModule,
    MessagingModule,
    LoggingModule,
    DatabaseModule,
    PersonalDataModule,
    AuditModule,
    GroupsModule,
    FellowshipsModule,
    NewsletterModule,
    NotificationsModule,
    FeedModule,
    HealthModule,
  ],
  controllers: [
    AppController,
    AuthController,
    MemberController,
    ChildrenAdminController,
    ChildrenController,
    SpousesController,
    SafetyController,
    AccessController,
    DepartmentsController,
    DepartmentWallController,
    ContentController,
    UploadController,
    BibleController,
    CounsellingController,
    PrayerController,
    HelpBankController,
    DashboardController,
    QuizController,
    TestimoniesController,
    RecognitionFeedbackController,
    FeedbackController,
    LivestreamSettingsController,
    ChurchSettingsController,
    GivingController,
    CalendarController,
    RostersController,
    TeamHelpersController,
    TriviaController,
    ClassQuizzesController,
    QuestionBankController,
    GroupWallController,
    NewcomersController,
    AccountInvitesController,
    DevotionalsController,
    HymnsController,
    DeclarationsController,
    HomepageSettingsController,
    MemberEmailsController,
    MemberEmailSettingsController,
    BulletinController,
    TelemetryController,
  ],
  providers: [
    AppService,
    MemberService,
    ChildrenService,
    SpousesService,
    ChildrenAdminService,
    ChildInviteService,
    SafetyService,
    AccessService,
    DepartmentsService,
    DepartmentWallService,
    ContentService,
    UploadService,
    BibleService,
    CounsellingService,
    PrayerService,
    HelpBankService,
    DashboardService,
    QuizService,
    TestimoniesService,
    RecognitionFeedbackService,
    LivestreamSettingsService,
    ChurchSettingsService,
    ChurchProfileService,
    GivingService,
    CalendarService,
    RostersService,
    TeamHelpersService,
    TriviaService,
    ClassQuizzesService,
    QuestionBankService,
    GroupWallService,
    NewcomersService,
    AccountInvitesService,
    DevotionalsService,
    HymnsService,
    DeclarationsService,
    HomepageSettingsService,
    ShareImageService,
    MemberEmailsService,
    SignupRemindersService,
    NewcomerThanksService,
    BulletinService,
    ObjectStorage,
    TelemetryLifecycle,
    { provide: OAuth2Client, useFactory: () => new OAuth2Client() },
    {
      provide: AuthFlowService,
      useFactory: (
        prisma: PrismaService,
        messages: MessageQueueService,
        config: ConfigService<AppConfig, true>,
        tokens: AuthTokenStore,
        audit: AuditService,
      ) => new AuthFlowService(prisma, messages, config, tokens, audit),
      inject: [
        PrismaService,
        MessageQueueService,
        ConfigService,
        AuthTokenStore,
        AuditService,
      ],
    },
    {
      provide: AuthService,
      useFactory: (
        prisma: PrismaService,
        jwt: JwtService,
        config: ConfigService<AppConfig, true>,
        google: OAuth2Client,
        tokens: AuthTokenStore,
        audit: AuditService,
      ) => new AuthService(prisma, jwt, config, google, tokens, audit),
      inject: [
        PrismaService,
        JwtService,
        ConfigService,
        OAuth2Client,
        AuthTokenStore,
        AuditService,
      ],
    },
    DocumentUploadInterceptor,
    {
      provide: APP_GUARD,
      useFactory: (
        reflector: Reflector,
        jwt: JwtService,
        config: ConfigService<AppConfig, true>,
        prisma: PrismaService,
        tokens: AuthTokenStore,
      ) => new AuthGuard(reflector, jwt, config, prisma, tokens),
      inject: [
        Reflector,
        JwtService,
        ConfigService,
        PrismaService,
        AuthTokenStore,
      ],
    },
    {
      provide: APP_GUARD,
      useFactory: (reflector: Reflector) => new ScopesGuard(reflector),
      inject: [Reflector],
    },
    {
      provide: APP_FILTER,
      useFactory: (logger: Logger) => new HttpExceptionFilter(logger),
      inject: [Logger],
    },
    {
      provide: APP_INTERCEPTOR,
      useFactory: (logger: Logger) => new RequestInterceptor(logger),
      inject: [Logger],
    },
    {
      provide: APP_INTERCEPTOR,
      useFactory: (reflector: Reflector, audit: AuditService, logger: Logger) =>
        new AuditInterceptor(reflector, audit, logger),
      inject: [Reflector, AuditService, Logger],
    },
    {
      provide: APP_INTERCEPTOR,
      useFactory: (reflector: Reflector) => new ResponseInterceptor(reflector),
      inject: [Reflector],
    },
    {
      provide: APP_PIPE,
      useFactory: () =>
        new ValidationPipe({
          transform: true,
          whitelist: true,
          forbidNonWhitelisted: true,
          validationError: { target: false, value: false },
          exceptionFactory: (errors = []) =>
            new BadRequestException({
              message: 'Validation failed',
              errors: AppUtilities.formatValidationErrors(errors),
            }),
        }),
    },
  ],
})
export class AppModule {}
