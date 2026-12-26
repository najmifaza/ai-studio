import { useEffect, useState, type FormEvent } from 'react';
import { Moon, Sun, AlertCircle, ArrowRight, Eye, EyeOff } from 'lucide-react';
import { apiRequest, ApiError, ROLE_LABELS } from '../lib/api.ts';
import type { DemoAccount, User } from '../types.ts';
import { Avatar } from './Avatar.tsx';

interface AuthPageProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onAuthenticated: (user: User) => void;
}

export function AuthPage({ theme, onToggleTheme, onAuthenticated }: AuthPageProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [nama, setNama] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);
  const [demoPasswordHint, setDemoPasswordHint] = useState<string>('');

  useEffect(() => {
    let active = true;
    apiRequest<{ accounts: DemoAccount[]; demoPasswordHint: string }>('/api/auth/demo-accounts')
      .then((res) => {
        if (!active) return;
        setDemoAccounts(res.accounts);
        setDemoPasswordHint(res.demoPasswordHint);
      })
      .catch(() => {
        // Silent fallback if demo endpoint unavailable
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body = mode === 'login' ? { email, password } : { nama, email, password };
      const res = await apiRequest<{ user: User }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      onAuthenticated(res.user);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Tidak dapat terhubung ke server. Coba lagi.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  function fillDemo(acc: DemoAccount) {
    setMode('login');
    setEmail(acc.email);
    setPassword(demoPasswordHint);
    setError(null);
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-[#0B0F17] dark:text-slate-100">
      {/* Minimal single-row top bar */}
      <header className="flex items-center justify-between gap-8 px-5 sm:px-8 h-14 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1520]">
        <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
          TugasTim
        </span>
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
          className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          <span>{theme === 'dark' ? 'Terang' : 'Gelap'}</span>
        </button>
      </header>

      {/* Main split workspace */}
      <main className="flex-1 flex items-center justify-center px-4 py-10 sm:py-14">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
          {/* Left editorial intro & demo accounts */}
          <section className="lg:col-span-6 flex flex-col justify-between gap-8">
            <div className="space-y-4">
              <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
                Workspace Kanban Kolaboratif
              </p>
              <h1
                className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight"
                style={{ textWrap: 'balance' }}
              >
                Kelola alur kerja tim secara presisi dan sinkron.
              </h1>
              <p className="text-sm sm:text-[15px] leading-relaxed text-slate-600 dark:text-slate-400 max-w-md">
                Papan kanban dengan hak akses per proyek, pembaruan realtime antar tab, perlindungan konflik edit otomatis, serta penyimpanan lampiran terverifikasi.
              </p>
            </div>

            {/* Demo accounts quick-fill list */}
            {demoAccounts.length > 0 && (
              <div className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Akun contoh untuk pengujian peran
                  </h2>
                  {demoPasswordHint && (
                    <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      Sandi: {demoPasswordHint}
                    </span>
                  )}
                </div>
                <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#111827]">
                  {demoAccounts.map((acc) => (
                    <button
                      key={acc.email}
                      type="button"
                      onClick={() => fillDemo(acc)}
                      className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar name={acc.nama} src={acc.avatarUrl} size="md" />
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {acc.nama}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {ROLE_LABELS[acc.role]} · {acc.email}
                          </div>
                        </div>
                      </div>
                      <span className="text-xs font-medium text-blue-700 dark:text-blue-400 whitespace-nowrap shrink-0">
                        Gunakan
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Right Auth form card (single-elevation hairline) */}
          <section className="lg:col-span-6 flex items-center">
            <div className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8">
              {/* Segmented mode switch */}
              <div
                role="tablist"
                aria-label="Pilih mode autentikasi"
                className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg mb-6"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'login'}
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className={`py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                    mode === 'login'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-[#1E293B] dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  Masuk
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'register'}
                  onClick={() => {
                    setMode('register');
                    setError(null);
                  }}
                  className={`py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                    mode === 'register'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-[#1E293B] dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  Daftar
                </button>
              </div>

              <h2 className="text-lg font-semibold text-slate-900 dark:text-white mb-1">
                {mode === 'login' ? 'Masuk ke akun Anda' : 'Buat akun baru'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-6">
                {mode === 'login'
                  ? 'Sesi dilindungi cookie httpOnly dan pembatasan 5 kali gagal per menit.'
                  : 'Kata sandi minimal 8 karakter dan disimpan dengan hash kriptografis.'}
              </p>

              {error && (
                <div
                  role="alert"
                  className="mb-5 flex items-start gap-2.5 p-3 rounded-lg border border-red-200 bg-red-50 text-red-800 dark:border-red-900/70 dark:bg-red-950/50 dark:text-red-200 text-xs leading-relaxed"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === 'register' && (
                  <div>
                    <label
                      htmlFor="auth-nama"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Nama lengkap
                    </label>
                    <input
                      id="auth-nama"
                      type="text"
                      required
                      minLength={2}
                      maxLength={100}
                      autoComplete="name"
                      value={nama}
                      onChange={(e) => setNama(e.target.value)}
                      placeholder="Contoh: Raka Mahendra"
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Email
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nama@tugastim.id"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  />
                </div>

                <div>
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Kata sandi
                  </label>
                  <div className="relative">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={mode === 'register' ? 8 : 1}
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'register' ? 'Minimal 8 karakter' : 'Masukkan kata sandi'}
                      className="w-full pl-3 pr-10 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 mt-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-500"
                >
                  <span>
                    {submitting
                      ? mode === 'login'
                        ? 'Memverifikasi...'
                        : 'Mendaftarkan...'
                      : mode === 'login'
                        ? 'Masuk'
                        : 'Buat Akun'}
                  </span>
                  {!submitting && <ArrowRight className="h-4 w-4" />}
                </button>
              </form>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
