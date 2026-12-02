import { Test, TestingModule } from '@nestjs/testing';
import { TitsResolver } from './tits.resolver';
import { TitsService } from './tits.service';

describe('TitsResolver', () => {
  let resolver: TitsResolver;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [TitsResolver, TitsService],
    }).compile();

    resolver = module.get<TitsResolver>(TitsResolver);
  });

  it('should be defined', () => {
    expect(resolver).toBeDefined();
  });
});
