import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreateTaskDto } from './dto/create-task.dto';
import { Task } from './task.entity';

@Injectable()
export class TasksService {
  constructor(
    @InjectRepository(Task)
    private readonly tasks: Repository<Task>,
  ) {}

  findAll(): Promise<Task[]> {
    return this.tasks.find({ order: { createdAt: 'DESC' } });
  }

  create(dto: CreateTaskDto): Promise<Task> {
    const task = this.tasks.create({ title: dto.title });
    return this.tasks.save(task);
  }
}
