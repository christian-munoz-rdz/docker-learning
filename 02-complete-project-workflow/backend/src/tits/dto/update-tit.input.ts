import { CreateTitInput } from './create-tit.input';
import { InputType, Field, Int, PartialType } from '@nestjs/graphql';

@InputType()
export class UpdateTitInput extends PartialType(CreateTitInput) {
  @Field(() => Int)
  id: number;
}
