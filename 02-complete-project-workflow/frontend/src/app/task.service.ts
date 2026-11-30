import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { Task } from './task';

// The Angular bundle runs in the browser on the host, so it uses the published
// port. The Compose hostname `api` only exists inside the Docker network.
const API_URL = 'http://localhost:3000';

@Injectable({ providedIn: 'root' })
export class TaskService {
  private readonly http = inject(HttpClient);

  list(): Observable<Task[]> {
    return this.http.get<Task[]>(`${API_URL}/tasks`);
  }

  create(title: string): Observable<Task> {
    return this.http.post<Task>(`${API_URL}/tasks`, { title });
  }
}
