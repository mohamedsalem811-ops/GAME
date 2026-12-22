import { PublicSiteController, AdminWebsiteController } from './website/website.controller';
import { WebsiteService } from './website/website.service';
import { OfficeOrdersController } from './orders/office.controller';
import { OfficeOrdersService } from './orders/office.service';
import { ReportsController } from './reports/reports.controller';
import { ReportsService } from './reports/reports.service';
import { AdminSupportController, PublicSupportController, SupportController } from './support/support.controller';
import { SupportService } from './support/support.service';
import { PeopleController } from './people/people.controller';
import { PeopleService } from './people/people.service';
import { TowerController } from './tower/tower.controller';
import { TowerService } from './tower/tower.service';
import { DynamicModule, Global, Inject, Logger, Module, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import Redis from 'ioredis';
import { normalizeLibyanPhone } from '@wasly/shared';
import { APP_CONFIG, AppConfig } from './config';
import { KV_STORE, KvStore, RedisKvStore } from './common/kv-store';
import { IdempotencyInterceptor } from './common/idempotency';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { ErrorsService } from './errors/errors.service';
import { PrivacyService } from './privacy/privacy.service';
import { PrivacyController, PublicPrivacyController } from './privacy/privacy.controller';
import { LegalController } from './privacy/legal';
import { CollectionController } from './collection/collection.controller';
import { CollectionService } from './collection/collection.service';
import { PilotService } from './pilot/pilot.service';
import { PilotController } from './pilot/pilot.controller';
import { FeaturesService } from './features/features.service';
import { AddressesService } from './orders/addresses.service';
import { AdminAddressesController } from './orders/admin-addresses.controller';
import { AdminFeaturesController } from './features/features.controller';
import { MonitorService } from './monitor/monitor.service';
import { MonitorController } from './monitor/monitor.controller';
import { ErrorLogFilter } from './errors/errors.filter';
import { AdminErrorsController, ErrorReportController } from './errors/errors.controller';
import { DbModule } from './db/db.module';
import { DB, Db, runMigrations } from './db/database';
import { LoginSmsService } from './auth/login-sms.service';
import { ConsoleSmsSender, ResalaSmsSender, SMS_SENDER } from './sms/sms-sender';
import { ExpoPushSender, LogPushSender, PUSH_SENDER } from './push/push-sender';
import { PushService } from './push/push.service';
import { PushController } from './push/push.controller';
import { OtpService } from './auth/otp.service';
import { TokensService } from './auth/tokens.service';
import { AuthService } from './auth/auth.service';
import { SignInService } from './auth/sign-in.service';
import { PasskeyService } from './auth/passkey.service';
import { AuthGuard } from './auth/guards';
import { AuthController } from './auth/auth.controller';
import { UsersService } from './users/users.service';
import { AdminController } from './admin/admin.controller';
import { HealthController } from './health/health.controller';
import { PricingService } from './pricing/pricing.service';
import { AdminPricingController } from './pricing/admin-pricing.controller';
import { OrdersService } from './orders/orders.service';
import { GeocodeService } from './geo/geocode.service';
import { SellerController } from './orders/seller.controller';
import { PublicController } from './orders/public.controller';
import { MyPlacesController } from './orders/my-places.controller';
import { MyPlacesService } from './orders/my-places.service';
import { WindowsService } from './orders/windows.service';
import { DiskFileStore, FILE_STORE } from './photos/file-store';
import { PhotosService } from './photos/photos.service';
import { PhotosController } from './photos/photos.controller';
import { VoiceService } from './voice/voice.service';
import { VoiceController } from './voice/voice.controller';
import { AdminInvitesController, InvitesController, PublicInvitesController } from './money/invites.controller';
import { InvitesService } from './money/invites.service';
import { OrderCardService } from './push/order-card.service';
import { FinanceService } from './money/finance.service';
import { MoneyController } from './money/money.controller';
import { AdminBankAccountsController, AdminBankPayoutsController, AdminPayoutBatchesController, SellerBankAccountController } from './money/bank-accounts.controller';
import { PayoutsService } from './money/payouts.service';
import { PayoutBatchesService } from './money/payout-batches.service';
import { StatementsService } from './money/statements.service';
import { PlacesService } from './orders/places.service';
import { SellerDocsService } from './money/seller-docs.service';
import { PublicSellerDocsController, SellerDocsController } from './money/seller-docs.controller';
import { AdminStatementsController } from './money/statements.controller';
import { BankAccountsService } from './money/bank-accounts.service';
import { DriversService } from './drivers/drivers.service';
import { DocumentExpiryService } from './drivers/document-expiry.service';
import { CardsController, PublicCardsController } from './reports/cards.controller';
import { CardsService } from './reports/cards.service';
import { DemandService } from './reports/demand.service';
import { AdminWhatsappController, WhatsappWebhookController } from './whatsapp/whatsapp.controller';
import { WhatsappClient } from './whatsapp/whatsapp-client';
import { WhatsappInboundService } from './whatsapp/whatsapp-inbound.service';
import { WhatsappService } from './whatsapp/whatsapp.service';
import { SellerSummaryService } from './orders/seller-summary.service';
import { AdminDriversController, DriverController } from './drivers/drivers.controller';
import { SetupController } from './setup/setup.controller';
import { AdminDispatchController, DriverWorkController } from './dispatch/dispatch.controller';
import { DispatchService } from './dispatch/dispatch.service';
import { JobService } from './dispatch/job.service';
import { TrackingService } from './orders/tracking.service';
import { ChatService } from './orders/chat.service';
import { SetupService } from './setup/setup.service';

@Global()
@Module({})
class CoreModule {
  static forRoot(config: AppConfig, kv?: KvStore): DynamicModule {
    return {
      module: CoreModule,
      providers: [
        { provide: APP_CONFIG, useValue: config },
        kv
          ? { provide: KV_STORE, useValue: kv }
          : { provide: KV_STORE, useFactory: () => new RedisKvStore(new Redis(config.REDIS_URL)) },
        { provide: FILE_STORE, useValue: new DiskFileStore(config.FILES_DIR) },
        {
          provide: SMS_SENDER,
          inject: [KV_STORE],
          useFactory: (store: KvStore) =>
            config.SMS_PROVIDER === 'resala'
              ? new ResalaSmsSender({
                  apiKey: config.RESALA_API_KEY!,
                  sender: config.RESALA_SENDER || undefined,
                  test: config.RESALA_TEST_MODE,
                })
              : new ConsoleSmsSender(store),
        },
        {
          provide: PUSH_SENDER,
          inject: [KV_STORE],
          // Tests keep messages in a log; everywhere else they go through Expo.
          useFactory: (store: KvStore) => (config.NODE_ENV === 'test' ? new LogPushSender(store) : new ExpoPushSender()),
        },
      ],
      exports: [APP_CONFIG, KV_STORE, SMS_SENDER, FILE_STORE, PUSH_SENDER],
    };
  }
}

@Module({})
export class AppModule implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Bootstrap');

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(KV_STORE) private readonly kv: KvStore,
    private readonly users: UsersService,
    private readonly drivers: DriversService,
  ) {}

  static forRoot(config: AppConfig, kv?: KvStore): DynamicModule {
    return {
      module: AppModule,
      imports: [CoreModule.forRoot(config, kv), DbModule, JwtModule.register({})],
      controllers: [AuthController, AdminController, HealthController, SellerController, PublicController, AdminPricingController, PhotosController, DriverController, AdminDriversController, SetupController, DriverWorkController, AdminDispatchController, PushController, VoiceController, MoneyController, TowerController, PeopleController, SupportController, AdminSupportController, PublicSupportController, ReportsController, OfficeOrdersController, ErrorReportController, AdminErrorsController, PrivacyController, PublicPrivacyController, LegalController, CollectionController, PilotController, MonitorController, PublicSiteController, AdminWebsiteController, AdminFeaturesController, AdminAddressesController, SellerBankAccountController, AdminBankAccountsController, AdminBankPayoutsController, AdminPayoutBatchesController, AdminStatementsController, SellerDocsController, PublicSellerDocsController, MyPlacesController, CardsController, PublicCardsController, WhatsappWebhookController, AdminWhatsappController, InvitesController, PublicInvitesController, AdminInvitesController],
      providers: [{ provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor }, { provide: APP_FILTER, useClass: ErrorLogFilter }, FeaturesService, AddressesService, WebsiteService, ErrorsService, PrivacyService, CollectionService, PilotService, MonitorService, UsersService, LoginSmsService, OtpService, TokensService, SignInService, PasskeyService, AuthService, AuthGuard, PricingService, OrdersService, PhotosService, DriversService, DocumentExpiryService, SellerSummaryService, SetupService, DispatchService, JobService, PushService, TrackingService, ChatService, VoiceService, FinanceService, BankAccountsService, PayoutsService, PayoutBatchesService, StatementsService, SellerDocsService, PlacesService, MyPlacesService, WindowsService, TowerService, PeopleService, SupportService, ReportsService, OfficeOrdersService, GeocodeService, CardsService, DemandService, WhatsappClient, WhatsappService, WhatsappInboundService, InvitesService, OrderCardService],
    };
  }

  async onApplicationBootstrap() {
    await runMigrations(this.db);
    // After the tables exist: a new edition of the driver contract becomes the version to sign.
    await this.drivers.upgradeContractEdition().catch((e) => this.logger.error(`contract edition upgrade failed: ${(e as Error).message}`));
    const phone = this.config.SUPER_ADMIN_PHONE && normalizeLibyanPhone(this.config.SUPER_ADMIN_PHONE);
    if (phone) {
      const existing = await this.users.findByPhone(phone);
      if (existing?.role !== 'super_admin') {
        try {
          await this.users.upsertStaff(null, phone, 'super_admin');
          this.logger.log(`Super admin ready: ${phone}`);
        } catch (e) {
          // The number already belongs to a seller or driver: never take their account over.
          this.logger.error(`SUPER_ADMIN_PHONE could not be made super admin: ${(e as Error).message}`);
        }
      }
    }
  }

  async onApplicationShutdown() {
    if (this.kv instanceof RedisKvStore) await this.kv.quit();
  }
}
