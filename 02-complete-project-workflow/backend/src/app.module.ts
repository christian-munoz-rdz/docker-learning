import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { DatabaseModule } from './database/database.module';
import { HealthController } from './health/health.controller';
import { TasksModule } from './tasks/tasks.module';
import { TitsModule } from './tits/tits.module';

const databaseEnabled = process.env.SKIP_DATABASE !== 'true';

@Module({
  imports: databaseEnabled ? [DatabaseModule, TasksModule] : [],
  controllers: databaseEnabled
    ? [AppController, HealthController]
    : [AppController],
  providers: [AppService],
})
export class AppModule {}
