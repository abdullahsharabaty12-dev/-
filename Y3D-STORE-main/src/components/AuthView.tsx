import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Eye, EyeOff, Globe, MapPin, ShieldCheck, User as UserIcon } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { ApiError, api } from '../lib/api.ts';
import { validateEmail, validatePassword } from '../lib/commerce.ts';
import { ImageWithFallback } from './ImageWithFallback.tsx';
import { PrivacyPolicyView } from './PrivacyPolicyView.tsx';

type AuthMode = 'login' | 'register-step1' | 'register-step2';

export function AuthView() {
  const { lang, toggleLang, t, setUser, store } = useApp();
  const [mode, setMode] = useState<AuthMode>('login');
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [location, setLocation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const storeName = lang === 'ar' ? store?.nameAr || t.appNameFallback : store?.nameEn || t.appNameFallback;
  const storeDesc = lang === 'ar' ? store?.descriptionAr || '' : store?.descriptionEn || '';

  const mapError = (err: unknown): string => {
    if (err instanceof ApiError) {
      switch (err.errorCode) {
        case 'INVALID_EMAIL':
          return t.errInvalidEmail;
        case 'PASSWORD_REQUIRED':
          return t.errPasswordRequired;
        case 'PASSWORD_MIN_LENGTH':
          return t.errPasswordMinLength;
        case 'EMAIL_EXISTS':
          return t.errEmailExists;
        case 'DISPLAY_NAME_REQUIRED':
          return t.errDisplayNameRequired;
        case 'INVALID_CREDENTIALS':
          return t.errInvalidCredentials;
        default:
          return t.errGeneric;
      }
    }
    return t.errGeneric;
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!validateEmail(email)) {
      setError(t.errInvalidEmail);
      return;
    }
    if (!password) {
      setError(t.errPasswordRequired);
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.login(email, password);
      setUser(res.user);
    } catch (err) {
      setError(mapError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleStep1Next = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!validateEmail(email)) {
      setError(t.errInvalidEmail);
      return;
    }
    const pwd = validatePassword(password);
    if (!pwd.valid) {
      setError(pwd.reason === 'required' ? t.errPasswordRequired : t.errPasswordMinLength);
      return;
    }

    setSubmitting(true);
    try {
      await api.checkEmail(email, password);
      setMode('register-step2');
    } catch (err) {
      setError(mapError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleStep2Submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!displayName.trim()) {
      setError(t.errDisplayNameRequired);
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.register({
        email,
        password,
        displayName: displayName.trim(),
        location: location.trim(),
      });
      setUser(res.user);
    } catch (err) {
      setError(mapError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const switchMode = (nextMode: AuthMode) => {
    setError(null);
    setMode(nextMode);
  };

  const BackArrow = lang === 'ar' ? ArrowRight : ArrowLeft;

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#141413] flex flex-col">
      {/* Top Language Bar */}
      <header className="w-full max-w-5xl mx-auto px-5 pt-4 pb-2 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl overflow-hidden border border-[#E8E4DC] bg-white shrink-0">
            <ImageWithFallback
              src={store?.logoUrl}
              alt={storeName}
              className="w-full h-full object-cover"
              iconSize={18}
            />
          </div>
          <span className="text-sm font-semibold tracking-tight text-[#141413] truncate">
            {storeName}
          </span>
        </div>

        <button
          type="button"
          onClick={toggleLang}
          aria-label={t.languageLabel}
          className="min-h-[44px] px-3 inline-flex items-center gap-1.5 rounded-xl border border-[#E8E4DC] bg-white text-xs font-medium text-[#141413] hover:bg-[#F3F0EA] transition-colors whitespace-nowrap shrink-0"
        >
          <Globe size={15} />
          <span>{lang === 'en' ? t.switchToAr : t.switchToEn}</span>
        </button>
      </header>

      {/* Centered Mobile Auth Container or Privacy Policy */}
      {showPrivacy ? (
        <main className="flex-1 w-full max-w-2xl mx-auto px-5 py-6">
          <PrivacyPolicyView onBack={() => setShowPrivacy(false)} />
        </main>
      ) : (
        <main className="flex-1 w-full max-w-md mx-auto px-5 py-6 flex flex-col justify-center">
          <div className="mb-7">
          <div className="w-14 h-14 rounded-2xl overflow-hidden border border-[#E8E4DC] bg-white mb-4 shadow-xs">
            <ImageWithFallback
              src={store?.logoUrl}
              alt={storeName}
              className="w-full h-full object-cover"
              iconSize={24}
            />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[#141413]">
            {mode === 'login' ? t.signInTitle : t.createAccountTitle}
          </h1>
          <p className="mt-1.5 text-sm text-[#6B655D]">
            {mode === 'login'
              ? storeDesc || t.signInSubtitle
              : mode === 'register-step1'
                ? t.step1Label
                : t.step2Label}
          </p>
        </div>

        <div className="bg-white border border-[#E8E4DC] rounded-2xl p-5 shadow-xs">
          {error ? (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
            >
              {error}
            </div>
          ) : null}

          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4" noValidate>
              <div>
                <label htmlFor="login-email" className="block text-xs font-medium text-[#4A453F] mb-1.5">
                  {t.emailLabel}
                </label>
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t.emailPlaceholder}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413] placeholder:text-[#9A938A] focus:outline-none focus:border-[#141413]"
                />
              </div>

              <div>
                <label htmlFor="login-password" className="block text-xs font-medium text-[#4A453F] mb-1.5">
                  {t.passwordLabel}
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    dir="ltr"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t.passwordPlaceholder}
                    className="w-full min-h-[44px] px-3.5 pe-11 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413] placeholder:text-[#9A938A] focus:outline-none focus:border-[#141413]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute end-1 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center text-[#6B655D] hover:text-[#141413]"
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[48px] rounded-xl bg-[#141413] text-white text-sm font-semibold hover:bg-[#2A2927] active:scale-[0.99] transition-all disabled:opacity-60"
              >
                {submitting ? t.loading : t.loginButton}
              </button>
            </form>
          )}

          {mode === 'register-step1' && (
            <form onSubmit={handleStep1Next} className="space-y-4" noValidate>
              <div className="flex items-center gap-2 text-xs text-[#8C6239] font-medium pb-1 border-b border-[#F3F0EA]">
                <ShieldCheck size={15} />
                <span>{t.step1Label}</span>
              </div>

              <div>
                <label htmlFor="reg-email" className="block text-xs font-medium text-[#4A453F] mb-1.5">
                  {t.emailLabel}
                </label>
                <input
                  id="reg-email"
                  type="email"
                  autoComplete="email"
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t.emailPlaceholder}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413] placeholder:text-[#9A938A] focus:outline-none focus:border-[#141413]"
                />
              </div>

              <div>
                <label htmlFor="reg-password" className="block text-xs font-medium text-[#4A453F] mb-1.5">
                  {t.passwordLabel}
                </label>
                <div className="relative">
                  <input
                    id="reg-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    dir="ltr"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t.passwordPlaceholder}
                    className="w-full min-h-[44px] px-3.5 pe-11 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413] placeholder:text-[#9A938A] focus:outline-none focus:border-[#141413]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute end-1 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center text-[#6B655D] hover:text-[#141413]"
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[48px] rounded-xl bg-[#141413] text-white text-sm font-semibold hover:bg-[#2A2927] active:scale-[0.99] transition-all disabled:opacity-60"
              >
                {submitting ? t.loading : t.nextStepButton}
              </button>
            </form>
          )}

          {mode === 'register-step2' && (
            <form onSubmit={handleStep2Submit} className="space-y-4" noValidate>
              <div className="flex items-center justify-between pb-1 border-b border-[#F3F0EA]">
                <div className="flex items-center gap-2 text-xs text-[#8C6239] font-medium">
                  <UserIcon size={15} />
                  <span>{t.step2Label}</span>
                </div>
                <button
                  type="button"
                  onClick={() => switchMode('register-step1')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#6B655D] hover:text-[#141413] min-h-[36px]"
                >
                  <BackArrow size={14} />
                  <span>{t.backToStep1}</span>
                </button>
              </div>

              <div>
                <label htmlFor="reg-display-name" className="block text-xs font-medium text-[#4A453F] mb-1.5">
                  {t.displayNameLabel} <span className="text-rose-600">*</span>
                </label>
                <input
                  id="reg-display-name"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={t.displayNamePlaceholder}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413] placeholder:text-[#9A938A] focus:outline-none focus:border-[#141413]"
                />
              </div>

              <div>
                <label htmlFor="reg-location" className="block text-xs font-medium text-[#4A453F] mb-1.5">
                  {t.locationLabel}{' '}
                  <span className="text-[#8C857B] font-normal">({t.optional})</span>
                </label>
                <div className="relative">
                  <MapPin
                    size={16}
                    className="absolute start-3.5 top-1/2 -translate-y-1/2 text-[#8C857B]"
                  />
                  <input
                    id="reg-location"
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder={t.locationPlaceholder}
                    className="w-full min-h-[44px] ps-10 pe-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413] placeholder:text-[#9A938A] focus:outline-none focus:border-[#141413]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[48px] rounded-xl bg-[#141413] text-white text-sm font-semibold hover:bg-[#2A2927] active:scale-[0.99] transition-all disabled:opacity-60"
              >
                {submitting ? t.loading : t.completeSignupButton}
              </button>
            </form>
          )}
        </div>

        {/* Toggle between Sign In and Create Account */}
        <div className="mt-5 text-center text-sm text-[#6B655D]">
          {mode === 'login' ? (
            <p>
              {t.noAccountPrompt}{' '}
              <button
                type="button"
                onClick={() => switchMode('register-step1')}
                className="font-semibold text-[#141413] underline underline-offset-4 hover:text-[#8C6239] min-h-[44px] px-1"
              >
                {t.createAccountLink}
              </button>
            </p>
          ) : (
            <p>
              {t.haveAccountPrompt}{' '}
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="font-semibold text-[#141413] underline underline-offset-4 hover:text-[#8C6239] min-h-[44px] px-1"
              >
                {t.signInLink}
              </button>
            </p>
          )}
        </div>

        <div className="mt-2 text-center">
          <button
            type="button"
            onClick={() => setShowPrivacy(true)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6B655D] hover:text-[#141413] underline underline-offset-4 min-h-[44px] px-2"
          >
            <ShieldCheck size={14} />
            <span>{t.privacyPolicyLink}</span>
          </button>
        </div>
      </main>
      )}
    </div>
  );
}
