import { Injectable } from '@nestjs/common';
import { CreateTitInput } from './dto/create-tit.input';
import { UpdateTitInput } from './dto/update-tit.input';

@Injectable()
export class TitsService {
  create(createTitInput: CreateTitInput) {
    return 'This action adds a new tit';
  }

  findAll() {
    return `This action returns all tits`;
  }

  findOne(id: number) {
    return `This action returns a #${id} tit`;
  }

  update(id: number, updateTitInput: UpdateTitInput) {
    return `This action updates a #${id} tit`;
  }

  remove(id: number) {
    return `This action removes a #${id} tit`;
  }
}
