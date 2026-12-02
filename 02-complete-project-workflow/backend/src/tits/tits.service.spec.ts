import { Test, TestingModule } from '@nestjs/testing';
import { TitsService } from './tits.service';

describe('TitsService', () => {
  let service: TitsService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [TitsService],
    }).compile();

    service = module.get<TitsService>(TitsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
