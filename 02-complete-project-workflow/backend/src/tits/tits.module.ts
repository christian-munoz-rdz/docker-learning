import { Module } from '@nestjs/common';
import { TitsService } from './tits.service';
import { TitsResolver } from './tits.resolver';

@Module({
  providers: [TitsResolver, TitsService],
})
export class TitsModule {}
