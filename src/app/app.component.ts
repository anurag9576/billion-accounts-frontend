import {
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { catchError, distinctUntilChanged, map, of, switchMap, timer } from 'rxjs';
import {
  AccountApiService,
  AccountStatsResponse,
  SignupResponse,
} from './services/account-api.service';

const USERNAME_REGEX = /^[a-zA-Z0-9_.-]{3,30}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export type CheckStatus = 'idle' | 'checking' | 'available' | 'taken' | 'error';

export interface FieldCheckState {
  status: CheckStatus;
  tookMs: number | null;
  message: string;
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [ReactiveFormsModule],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
})
export class AppComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(AccountApiService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly usernameInput = viewChild<ElementRef<HTMLInputElement>>('usernameInput');
  private readonly emailInput = viewChild<ElementRef<HTMLInputElement>>('emailInput');
  private readonly passwordInput = viewChild<ElementRef<HTMLInputElement>>('passwordInput');

  readonly signupForm = this.fb.nonNullable.group({
    username: ['', [Validators.required, Validators.pattern(USERNAME_REGEX)]],
    email: ['', [Validators.required, Validators.maxLength(254), Validators.pattern(EMAIL_REGEX)]],
    password: ['', [Validators.required, Validators.minLength(8), Validators.maxLength(128)]],
  });

  readonly showPassword = signal(false);
  readonly isSubmitting = signal(false);
  readonly liveAnnouncement = signal('');

  readonly usernameCheck = signal<FieldCheckState>({
    status: 'idle',
    tookMs: null,
    message: '',
  });
  readonly emailCheck = signal<FieldCheckState>({
    status: 'idle',
    tookMs: null,
    message: '',
  });

  readonly serverConflict = signal<{ field: 'username' | 'email' | null; message: string }>({
    field: null,
    message: '',
  });
  readonly submitResult = signal<SignupResponse | null>(null);
  readonly submitError = signal('');

  readonly stats = signal<AccountStatsResponse | null>(null);
  readonly lastCheckMs = signal<number | null>(null);

  readonly pipelineStage = computed<'idle' | 'checking' | 'ready' | 'conflict' | 'created'>(() => {
    if (this.submitResult()) {
      return 'created';
    }
    if (this.serverConflict().field || this.usernameCheck().status === 'taken' || this.emailCheck().status === 'taken') {
      return 'conflict';
    }
    if (this.usernameCheck().status === 'checking' || this.emailCheck().status === 'checking') {
      return 'checking';
    }
    if (this.usernameCheck().status === 'available' || this.emailCheck().status === 'available') {
      return 'ready';
    }
    return 'idle';
  });

  ngOnInit(): void {
    this.setupLiveUsernameCheck();
    this.setupLiveEmailCheck();
    this.refreshTelemetry();
  }

  private setupLiveUsernameCheck(): void {
    const ctrl = this.signupForm.controls.username;
    ctrl.valueChanges
      .pipe(
        map((raw) => raw.trim()),
        distinctUntilChanged(),
        switchMap((value) => {
          if (this.serverConflict().field === 'username') {
            this.serverConflict.set({ field: null, message: '' });
          }
          this.submitError.set('');

          if (!value || !USERNAME_REGEX.test(value)) {
            this.usernameCheck.set({ status: 'idle', tookMs: null, message: '' });
            return of(null);
          }

          this.usernameCheck.set({
            status: 'checking',
            tookMs: null,
            message: 'Checking username...',
          });

          return timer(220).pipe(
            switchMap(() =>
              this.api.checkAvailability({ username: value }).pipe(
                catchError(() => {
                  this.usernameCheck.set({
                    status: 'error',
                    tookMs: null,
                    message: 'Could not reach server',
                  });
                  return of(null);
                })
              )
            )
          );
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((res) => {
        if (!res?.username) {
          return;
        }
        const available = res.username.available;
        const msg = available ? 'Username is available' : 'Username is already taken';
        this.lastCheckMs.set(res.tookMs);
        this.usernameCheck.set({
          status: available ? 'available' : 'taken',
          tookMs: res.tookMs,
          message: msg,
        });
        this.liveAnnouncement.set(`${msg} in ${res.tookMs} milliseconds`);
      });
  }

  private setupLiveEmailCheck(): void {
    const ctrl = this.signupForm.controls.email;
    ctrl.valueChanges
      .pipe(
        map((raw) => raw.trim().toLowerCase()),
        distinctUntilChanged(),
        switchMap((value) => {
          if (this.serverConflict().field === 'email') {
            this.serverConflict.set({ field: null, message: '' });
          }
          this.submitError.set('');

          if (!value || value.length > 254 || !EMAIL_REGEX.test(value)) {
            this.emailCheck.set({ status: 'idle', tookMs: null, message: '' });
            return of(null);
          }

          this.emailCheck.set({
            status: 'checking',
            tookMs: null,
            message: 'Checking email...',
          });

          return timer(220).pipe(
            switchMap(() =>
              this.api.checkAvailability({ email: value }).pipe(
                catchError(() => {
                  this.emailCheck.set({
                    status: 'error',
                    tookMs: null,
                    message: 'Could not reach server',
                  });
                  return of(null);
                })
              )
            )
          );
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((res) => {
        if (!res?.email) {
          return;
        }
        const available = res.email.available;
        const msg = available ? 'Email is available' : 'Email is already taken';
        this.lastCheckMs.set(res.tookMs);
        this.emailCheck.set({
          status: available ? 'available' : 'taken',
          tookMs: res.tookMs,
          message: msg,
        });
        this.liveAnnouncement.set(`${msg} in ${res.tookMs} milliseconds`);
      });
  }

  togglePasswordVisibility(): void {
    this.showPassword.update((v) => !v);
  }

  onUsernameBlur(): void {
    this.signupForm.controls.username.markAsTouched();
  }

  onEmailBlur(): void {
    this.signupForm.controls.email.markAsTouched();
  }

  onPasswordBlur(): void {
    this.signupForm.controls.password.markAsTouched();
  }

  hasClientUsernameError(): boolean {
    const c = this.signupForm.controls.username;
    return c.touched && c.invalid;
  }

  hasClientEmailError(): boolean {
    const c = this.signupForm.controls.email;
    return c.touched && c.invalid;
  }

  hasClientPasswordError(): boolean {
    const c = this.signupForm.controls.password;
    return c.touched && c.invalid;
  }

  isUsernameInvalid(): boolean {
    return (
      this.hasClientUsernameError() ||
      this.usernameCheck().status === 'taken' ||
      this.serverConflict().field === 'username'
    );
  }

  isEmailInvalid(): boolean {
    return (
      this.hasClientEmailError() ||
      this.emailCheck().status === 'taken' ||
      this.serverConflict().field === 'email'
    );
  }

  usernameDescribedBy(): string {
    const ids = ['username-hint'];
    if (this.hasClientUsernameError() || this.serverConflict().field === 'username') {
      ids.push('username-error');
    }
    return ids.join(' ');
  }

  emailDescribedBy(): string {
    const ids = ['email-hint'];
    if (this.hasClientEmailError() || this.serverConflict().field === 'email') {
      ids.push('email-error');
    }
    return ids.join(' ');
  }

  passwordDescribedBy(): string {
    const ids = ['password-hint'];
    if (this.hasClientPasswordError()) {
      ids.push('password-error');
    }
    return ids.join(' ');
  }

  getUsernameErrorText(): string {
    const conflict = this.serverConflict();
    if (conflict.field === 'username') {
      return conflict.message;
    }
    const c = this.signupForm.controls.username;
    if (c.hasError('required')) {
      return 'Enter a username to continue.';
    }
    return 'Use 3 to 30 characters with letters, numbers, "_", ".", or "-".';
  }

  getEmailErrorText(): string {
    const conflict = this.serverConflict();
    if (conflict.field === 'email') {
      return conflict.message;
    }
    const c = this.signupForm.controls.email;
    if (c.hasError('required')) {
      return 'Enter an email address to continue.';
    }
    return 'Enter an email address in the format you@example.com.';
  }

  getPasswordErrorText(): string {
    const c = this.signupForm.controls.password;
    if (c.hasError('required')) {
      return 'Enter a password to continue.';
    }
    return 'Password must be between 8 and 128 characters.';
  }

  onSubmit(): void {
    this.submitResult.set(null);
    this.submitError.set('');
    this.serverConflict.set({ field: null, message: '' });

    if (this.signupForm.invalid) {
      this.signupForm.markAllAsTouched();
      this.focusFirstInvalidField();
      this.liveAnnouncement.set('Please fix the highlighted form errors before submitting.');
      return;
    }

    const raw = this.signupForm.getRawValue();
    this.isSubmitting.set(true);

    this.api
      .signup({
        username: raw.username.trim(),
        email: raw.email.trim().toLowerCase(),
        password: raw.password,
      })
      .subscribe({
        next: (res) => {
          this.isSubmitting.set(false);
          this.submitResult.set(res);
          this.signupForm.reset({ username: '', email: '', password: '' });
          this.signupForm.markAsPristine();
          this.signupForm.markAsUntouched();
          this.usernameCheck.set({ status: 'idle', tookMs: null, message: '' });
          this.emailCheck.set({ status: 'idle', tookMs: null, message: '' });
          this.liveAnnouncement.set(`Account ${res.user.username} created in ${res.tookMs} milliseconds.`);
          this.refreshTelemetry();
        },
        error: (err: HttpErrorResponse) => {
          this.isSubmitting.set(false);
          const payload = err.error as {
            field?: 'username' | 'email';
            message?: string;
          } | null;

          if (err.status === 409 && payload) {
            const field = payload.field === 'email' ? 'email' : 'username';
            const message = payload.message || `${field} is already taken`;
            this.serverConflict.set({ field, message });
            this.submitError.set(message);

            if (field === 'email') {
              this.emailCheck.set({ status: 'taken', tookMs: null, message });
              this.emailInput()?.nativeElement.focus();
            } else {
              this.usernameCheck.set({ status: 'taken', tookMs: null, message });
              this.usernameInput()?.nativeElement.focus();
            }
            this.liveAnnouncement.set(message);
            return;
          }

          const fallback = payload?.message || 'Unable to connect to the backend server on port 5000.';
          this.submitError.set(fallback);
          this.liveAnnouncement.set(fallback);
        },
      });
  }

  private focusFirstInvalidField(): void {
    if (this.signupForm.controls.username.invalid) {
      this.usernameInput()?.nativeElement.focus();
    } else if (this.signupForm.controls.email.invalid) {
      this.emailInput()?.nativeElement.focus();
    } else if (this.signupForm.controls.password.invalid) {
      this.passwordInput()?.nativeElement.focus();
    }
  }

  refreshTelemetry(): void {
    this.api.getStats().subscribe({
      next: (s) => this.stats.set(s),
      error: () => {
        this.stats.set(null);
      },
    });
  }
}
