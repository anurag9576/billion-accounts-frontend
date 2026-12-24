import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';

export interface FieldAvailability {
  value: string;
  normalized?: string;
  available: boolean;
}

export interface AvailabilityResponse {
  available: boolean;
  tookMs: number;
  username?: FieldAvailability;
  email?: FieldAvailability;
}

export interface SignupPayload {
  username: string;
  email: string;
  password: string;
}

export interface SignupResponse {
  message: string;
  tookMs: number;
  user: {
    id: string;
    username: string;
    email: string;
    createdAt: string;
  };
}

export interface AccountStatsResponse {
  estimatedAccounts: number;
  memory: {
    rssMB: number;
    heapUsedMB: number;
    heapTotalMB: number;
  };
}

export interface HealthResponse {
  status: string;
  database: {
    connected: boolean;
    state: string;
  };
  memory: {
    rssMB: number;
    heapUsedMB: number;
  };
  uptimeSeconds: number;
}

@Injectable({ providedIn: 'root' })
export class AccountApiService {
  private readonly http = inject(HttpClient);
  private readonly apiOrigin = 'http://localhost:5000';
  private readonly authBase = `${this.apiOrigin}/api/auth`;

  checkAvailability(query: { username?: string; email?: string }): Observable<AvailabilityResponse> {
    let params = new HttpParams();
    if (query.username?.trim()) {
      params = params.set('username', query.username.trim());
    }
    if (query.email?.trim()) {
      params = params.set('email', query.email.trim());
    }
    return this.http.get<AvailabilityResponse>(`${this.authBase}/check`, { params });
  }

  signup(payload: SignupPayload): Observable<SignupResponse> {
    return this.http.post<SignupResponse>(`${this.authBase}/signup`, payload);
  }

  getStats(): Observable<AccountStatsResponse> {
    return this.http.get<AccountStatsResponse>(`${this.authBase}/stats`);
  }

  getHealth(): Observable<HealthResponse> {
    return this.http.get<HealthResponse>(`${this.apiOrigin}/health`);
  }
}
