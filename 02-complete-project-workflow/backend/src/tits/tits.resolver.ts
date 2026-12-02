import { Resolver, Query, Mutation, Args, Int } from '@nestjs/graphql';
import { TitsService } from './tits.service';
import { Tit } from './entities/tit.entity';
import { CreateTitInput } from './dto/create-tit.input';
import { UpdateTitInput } from './dto/update-tit.input';

@Resolver(() => Tit)
export class TitsResolver {
  constructor(private readonly titsService: TitsService) {}

  @Mutation(() => Tit)
  createTit(@Args('createTitInput') createTitInput: CreateTitInput) {
    return this.titsService.create(createTitInput);
  }

  @Query(() => [Tit], { name: 'tits' })
  findAll() {
    return this.titsService.findAll();
  }

  @Query(() => Tit, { name: 'tit' })
  findOne(@Args('id', { type: () => Int }) id: number) {
    return this.titsService.findOne(id);
  }

  @Mutation(() => Tit)
  updateTit(@Args('updateTitInput') updateTitInput: UpdateTitInput) {
    return this.titsService.update(updateTitInput.id, updateTitInput);
  }

  @Mutation(() => Tit)
  removeTit(@Args('id', { type: () => Int }) id: number) {
    return this.titsService.remove(id);
  }
}
