import { DatePipe } from '@angular/common';
import { Component, inject, OnInit, signal } from '@angular/core';
import { Task } from '../task';
import { TaskService } from '../task.service';

@Component({
  selector: 'app-task-list',
  imports: [DatePipe],
  templateUrl: './task-list.html',
  styleUrl: './task-list.css',
})
export class TaskList implements OnInit {
  private readonly taskService = inject(TaskService);

  protected readonly tasks = signal<Task[]>([]);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly isLoading = signal(true);
  protected readonly isSaving = signal(false);
  protected title = '';

  ngOnInit(): void {
    this.load();
  }

  protected onTitleInput(event: Event): void {
    const input = event.target;
    if (input instanceof HTMLInputElement) {
      this.title = input.value;
    }
  }

  protected canSave(): boolean {
    return this.title.trim().length > 0 && !this.isSaving();
  }

  protected addTask(event: Event): void {
    event.preventDefault();
    const title = this.title.trim();
    if (!title || this.isSaving()) {
      return;
    }

    this.isSaving.set(true);
    this.errorMessage.set(null);
    this.taskService.create(title).subscribe({
      next: (task) => {
        this.tasks.update((current) => [task, ...current]);
        this.title = '';
        this.isSaving.set(false);
      },
      error: () => {
        this.errorMessage.set('No se pudo guardar la tarea.');
        this.isSaving.set(false);
      },
    });
  }

  private load(): void {
    this.isLoading.set(true);
    this.errorMessage.set(null);
    this.taskService.list().subscribe({
      next: (tasks) => {
        this.tasks.set(tasks);
        this.isLoading.set(false);
      },
      error: () => {
        this.errorMessage.set(
          'No se pudo contactar la API en http://localhost:3000.',
        );
        this.isLoading.set(false);
      },
    });
  }
}
