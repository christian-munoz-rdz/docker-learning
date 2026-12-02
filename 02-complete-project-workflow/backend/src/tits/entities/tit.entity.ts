import { ObjectType, Field, Int } from '@nestjs/graphql';

@ObjectType()
export class Tit {
  @Field(() => Int, { description: 'Example field (placeholder)' })
  exampleField: number;
}
