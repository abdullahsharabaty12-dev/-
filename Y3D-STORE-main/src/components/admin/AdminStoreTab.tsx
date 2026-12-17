import React, { useEffect, useState } from 'react';
import { Database, Download, ImagePlus, ShieldAlert, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { ApiError, api, readFileAsDataUrl } from '../../lib/api.ts';
import { validatePassword } from '../../lib/commerce.ts';
import { ImageWithFallback } from '../ImageWithFallback.tsx';

interface AdminStoreTabProps {
  onRefresh?: () => Promise<void>;
}

export function AdminStoreTab({ onRefresh }: AdminStoreTabProps) {
  const { t, store, refreshStore, showToast } = useApp();
  const [nameEn, setNameEn] = useState(store?.nameEn || '');
  const [nameAr, setNameAr] = useState(store?.nameAr || '');
  const [descriptionEn, setDescriptionEn] = useState(store?.descriptionEn || '');
  const [descriptionAr, setDescriptionAr] = useState(store?.descriptionAr || '');
  const [phone, setPhone] = useState(store?.phone || '');
  const [pickupAddressEn, setPickupAddressEn] = useState(store?.pickupAddressEn || '');
  const [pickupAddressAr, setPickupAddressAr] = useState(store?.pickupAddressAr || '');
  const [logoUrl, setLogoUrl] = useState(store?.logoUrl || '');
  const [savingStore, setSavingStore] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [savingPwd, setSavingPwd] = useState(false);

  const [downloadingDb, setDownloadingDb] = useState(false);
  const [showResetDbConfirm, setShowResetDbConfirm] = useState(false);
  const [resetDbPassword, setResetDbPassword] = useState('');
  const [resetDbError, setResetDbError] = useState<string | null>(null);
  const [resettingDb, setResettingDb] = useState(false);

  useEffect(() => {
    if (store) {
      setNameEn(store.nameEn);
      setNameAr(store.nameAr);
      setDescriptionEn(store.descriptionEn);
      setDescriptionAr(store.descriptionAr);
      setPhone(store.phone);
      setPickupAddressEn(store.pickupAddressEn);
      setPickupAddressAr(store.pickupAddressAr);
      setLogoUrl(store.logoUrl);
    }
  }, [store]);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await api.adminUploadImage(dataUrl);
      setLogoUrl(res.url);
    } catch (err) {
      showToast(err instanceof ApiError && err.message ? err.message : t.errGeneric);
    }
    e.target.value = '';
  };

  const handleSaveStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameEn.trim() || !nameAr.trim()) {
      showToast(t.errGeneric);
      return;
    }
    setSavingStore(true);
    try {
      await api.adminUpdateStore({
        nameEn: nameEn.trim(),
        nameAr: nameAr.trim(),
        descriptionEn: descriptionEn.trim(),
        descriptionAr: descriptionAr.trim(),
        phone: phone.trim(),
        pickupAddressEn: pickupAddressEn.trim(),
        pickupAddressAr: pickupAddressAr.trim(),
        logoUrl,
        currency: 'JOD',
      });
      await refreshStore();
      showToast(t.storeInfoSaved);
    } catch (err) {
      showToast(err instanceof ApiError && err.message ? err.message : t.errGeneric);
    } finally {
      setSavingStore(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError(null);
    if (!currentPassword) {
      setPwdError(t.errPasswordRequired);
      return;
    }
    const check = validatePassword(newPassword);
    if (!check.valid) {
      setPwdError(check.reason === 'required' ? t.errPasswordRequired : t.errPasswordMinLength);
      return;
    }

    setSavingPwd(true);
    try {
      await api.updatePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      showToast(t.passwordUpdated);
    } catch (err) {
      if (err instanceof ApiError && err.errorCode === 'INVALID_CREDENTIALS') {
        setPwdError(t.errInvalidCredentials);
      } else {
        setPwdError(t.errGeneric);
      }
    } finally {
      setSavingPwd(false);
    }
  };

  const handleDownloadDatabase = async (format?: 'db' | 'sql') => {
    setDownloadingDb(true);
    try {
      const { blob, filename } = await api.adminDownloadDatabase(format);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(t.databaseDownloadedToast);
    } catch {
      showToast(t.errGeneric);
    } finally {
      setDownloadingDb(false);
    }
  };

  const handleResetDatabase = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetDbError(null);
    if (!resetDbPassword) {
      setResetDbError(t.errPasswordRequired);
      return;
    }
    setResettingDb(true);
    try {
      await api.adminResetDatabase(resetDbPassword);
      setResetDbPassword('');
      setShowResetDbConfirm(false);
      await onRefresh?.();
      showToast(t.databaseResetSuccess);
    } catch (err) {
      if (err instanceof ApiError && err.errorCode === 'INVALID_CREDENTIALS') {
        setResetDbError(t.errInvalidCredentials);
      } else if (err instanceof ApiError && err.errorCode === 'PASSWORD_REQUIRED') {
        setResetDbError(t.errPasswordRequired);
      } else {
        setResetDbError(t.errGeneric);
      }
    } finally {
      setResettingDb(false);
    }
  };

  return (
    <div className="space-y-5">
      <form
        onSubmit={handleSaveStore}
        className="bg-white border border-[#E8E4DC] rounded-2xl p-4 space-y-4"
      >
        <h2 className="text-base font-bold text-[#141413]">{t.storeInfoTitle}</h2>

        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-2xl overflow-hidden border border-[#E8E4DC] bg-[#FAF9F6] shrink-0">
            <ImageWithFallback
              src={logoUrl}
              alt={nameEn || 'Store Logo'}
              className="w-full h-full object-cover"
              iconSize={22}
            />
          </div>
          <label className="min-h-[44px] px-4 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] inline-flex items-center gap-2 text-xs font-semibold text-[#141413] cursor-pointer hover:bg-[#F3F0EA]">
            <ImagePlus size={16} />
            <span>{t.storeLogoLabel}</span>
            <input type="file" accept="image/*" onChange={handleLogoUpload} className="sr-only" />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label htmlFor="store-name-en" className="block text-xs font-medium text-[#4A453F] mb-1">
              {t.storeNameEnLabel}
            </label>
            <input
              id="store-name-en"
              type="text"
              dir="ltr"
              value={nameEn}
              onChange={(e) => setNameEn(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413]"
            />
          </div>
          <div>
            <label htmlFor="store-name-ar" className="block text-xs font-medium text-[#4A453F] mb-1">
              {t.storeNameArLabel}
            </label>
            <input
              id="store-name-ar"
              type="text"
              dir="rtl"
              value={nameAr}
              onChange={(e) => setNameAr(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label htmlFor="store-desc-en" className="block text-xs font-medium text-[#4A453F] mb-1">
              {t.storeDescEnLabel}
            </label>
            <textarea
              id="store-desc-en"
              rows={2}
              dir="ltr"
              value={descriptionEn}
              onChange={(e) => setDescriptionEn(e.target.value)}
              className="w-full p-3 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413]"
            />
          </div>
          <div>
            <label htmlFor="store-desc-ar" className="block text-xs font-medium text-[#4A453F] mb-1">
              {t.storeDescArLabel}
            </label>
            <textarea
              id="store-desc-ar"
              rows={2}
              dir="rtl"
              value={descriptionAr}
              onChange={(e) => setDescriptionAr(e.target.value)}
              className="w-full p-3 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413]"
            />
          </div>
        </div>

        <div>
          <label htmlFor="store-phone" className="block text-xs font-medium text-[#4A453F] mb-1">
            {t.storePhoneLabel}
          </label>
          <input
            id="store-phone"
            type="text"
            dir="ltr"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label htmlFor="store-pickup-en" className="block text-xs font-medium text-[#4A453F] mb-1">
              {t.storePickupEnLabel}
            </label>
            <input
              id="store-pickup-en"
              type="text"
              dir="ltr"
              value={pickupAddressEn}
              onChange={(e) => setPickupAddressEn(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413]"
            />
          </div>
          <div>
            <label htmlFor="store-pickup-ar" className="block text-xs font-medium text-[#4A453F] mb-1">
              {t.storePickupArLabel}
            </label>
            <input
              id="store-pickup-ar"
              type="text"
              dir="rtl"
              value={pickupAddressAr}
              onChange={(e) => setPickupAddressAr(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413]"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={savingStore}
          className="w-full min-h-[48px] rounded-xl bg-[#141413] text-white text-sm font-semibold hover:bg-[#2A2927] disabled:opacity-60"
        >
          {savingStore ? t.loading : t.save}
        </button>
      </form>

      {/* Change Admin Password */}
      <form
        onSubmit={handleUpdatePassword}
        className="bg-white border border-[#E8E4DC] rounded-2xl p-4 space-y-4"
      >
        <h3 className="text-sm font-bold text-[#141413]">{t.securitySectionTitle}</h3>

        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 flex items-start gap-2.5 text-xs text-amber-900">
          <ShieldAlert size={16} className="shrink-0 mt-0.5" />
          <p>{t.securityWarning}</p>
        </div>

        {pwdError ? (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
          >
            {pwdError}
          </div>
        ) : null}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label htmlFor="admin-cur-pwd" className="block text-xs font-medium text-[#4A453F] mb-1">
              {t.currentPasswordLabel}
            </label>
            <input
              id="admin-cur-pwd"
              type="password"
              dir="ltr"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413]"
            />
          </div>
          <div>
            <label htmlFor="admin-new-pwd" className="block text-xs font-medium text-[#4A453F] mb-1">
              {t.newPasswordLabel}
            </label>
            <input
              id="admin-new-pwd"
              type="password"
              dir="ltr"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413]"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={savingPwd}
          className="min-h-[46px] px-5 rounded-xl border border-[#141413] bg-white text-[#141413] text-xs font-semibold hover:bg-[#FAF9F6] disabled:opacity-60"
        >
          {savingPwd ? t.loading : t.updatePasswordButton}
        </button>
      </form>

      {/* Database Backup & Admin-Only Reset */}
      <section className="bg-white border border-[#E8E4DC] rounded-2xl p-4 space-y-4">
        <div className="flex items-start gap-2.5">
          <Database size={18} className="text-[#8C6239] shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <h3 className="text-sm font-bold text-[#141413]">{t.databaseSectionTitle}</h3>
            <p className="text-xs text-[#6B655D] leading-relaxed">{t.databaseSectionSubtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={downloadingDb}
            onClick={() => handleDownloadDatabase()}
            className="min-h-[44px] px-4 rounded-xl bg-[#141413] text-white text-xs font-semibold inline-flex items-center gap-2 hover:bg-[#2A2927] disabled:opacity-60"
          >
            <Download size={15} />
            <span>{downloadingDb ? t.loading : t.downloadDatabaseButton}</span>
          </button>

          <button
            type="button"
            disabled={downloadingDb}
            onClick={() => handleDownloadDatabase('sql')}
            className="min-h-[44px] px-4 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-xs font-semibold text-[#141413] inline-flex items-center gap-2 hover:bg-[#F3F0EA] disabled:opacity-60"
          >
            <Download size={15} />
            <span>{t.downloadSqlButton}</span>
          </button>

          {!showResetDbConfirm ? (
            <button
              type="button"
              onClick={() => {
                setResetDbError(null);
                setResetDbPassword('');
                setShowResetDbConfirm(true);
              }}
              className="min-h-[44px] px-4 rounded-xl border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-700 inline-flex items-center gap-2 hover:bg-rose-100"
            >
              <Trash2 size={15} />
              <span>{t.resetDatabaseButton}</span>
            </button>
          ) : null}
        </div>

        {showResetDbConfirm ? (
          <form
            onSubmit={handleResetDatabase}
            className="space-y-3 pt-3 border-t border-rose-100"
            noValidate
          >
            <p className="text-xs text-rose-800 leading-relaxed">{t.resetDatabaseConfirmPrompt}</p>

            {resetDbError ? (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
              >
                {resetDbError}
              </div>
            ) : null}

            <div>
              <label
                htmlFor="reset-db-password"
                className="block text-xs font-medium text-[#4A453F] mb-1"
              >
                {t.currentPasswordLabel}
              </label>
              <input
                id="reset-db-password"
                type="password"
                autoComplete="current-password"
                dir="ltr"
                value={resetDbPassword}
                onChange={(e) => setResetDbPassword(e.target.value)}
                placeholder={t.passwordPlaceholder}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413] focus:outline-none focus:border-rose-500"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowResetDbConfirm(false);
                  setResetDbPassword('');
                  setResetDbError(null);
                }}
                className="flex-1 min-h-[44px] rounded-xl border border-[#E8E4DC] bg-white text-xs font-semibold text-[#141413] hover:bg-[#F3F0EA]"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                disabled={resettingDb}
                className="flex-1 min-h-[44px] rounded-xl bg-rose-700 text-white text-xs font-semibold hover:bg-rose-800 disabled:opacity-60"
              >
                {resettingDb ? t.loading : t.resetDatabaseConfirmAction}
              </button>
            </div>
          </form>
        ) : null}
      </section>
    </div>
  );
}
