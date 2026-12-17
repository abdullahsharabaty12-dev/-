import React, { useRef, useState } from 'react';
import { Edit2, FolderOpen, ImagePlus, Plus, Trash2, X } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { ApiError, api, readFileAsDataUrl } from '../../lib/api.ts';
import type { Category } from '../../lib/types.ts';
import { ImageWithFallback } from '../ImageWithFallback.tsx';

interface AdminCategoriesTabProps {
  categories: Category[];
  onRefresh: () => Promise<void>;
}

export function AdminCategoriesTab({ categories, onRefresh }: AdminCategoriesTabProps) {
  const { t, showToast } = useApp();
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [name, setName] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const scrollToForm = () => {
    window.requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const openCreate = () => {
    setEditing(null);
    setName('');
    setImageUrl('');
    setError(null);
    setIsFormOpen(true);
    scrollToForm();
  };

  const openEdit = (cat: Category) => {
    setEditing(cat);
    setName(cat.name);
    setImageUrl(cat.imageUrl);
    setError(null);
    setIsFormOpen(true);
    scrollToForm();
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await api.adminUploadImage(dataUrl);
      setImageUrl(res.url);
    } catch (err) {
      setError(err instanceof ApiError && err.message ? err.message : t.errGeneric);
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || uploadingImage) return;
    setError(null);
    if (!name.trim()) {
      setError(t.errGeneric);
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        await api.adminUpdateCategory(editing.id, { name: name.trim(), imageUrl });
      } else {
        await api.adminCreateCategory({ name: name.trim(), imageUrl });
      }
      await onRefresh();
      setIsFormOpen(false);
      showToast(t.save);
    } catch (err) {
      setError(err instanceof ApiError && err.message ? err.message : t.errGeneric);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (cat: Category) => {
    try {
      await api.adminDeleteCategory(cat.id);
      await onRefresh();
      showToast(t.delete);
    } catch {
      showToast(t.errGeneric);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-bold text-[#141413]">{t.adminTabCategories}</h2>
        <button
          type="button"
          onClick={openCreate}
          className="min-h-[44px] px-4 rounded-xl bg-[#141413] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#2A2927] whitespace-nowrap shrink-0"
        >
          <Plus size={16} />
          <span>{t.addCategory}</span>
        </button>
      </div>

      {isFormOpen ? (
        <form
          ref={formRef}
          onSubmit={handleSave}
          className="scroll-mt-20 bg-white border border-[#E8E4DC] rounded-2xl p-4 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-[#F3F0EA] pb-3">
            <h3 className="text-sm font-bold text-[#141413]">
              {editing ? t.editCategory : t.addCategory}
            </h3>
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              aria-label={t.close}
              className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-[#6B655D] hover:bg-[#F3F0EA]"
            >
              <X size={17} />
            </button>
          </div>

          {error ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
            >
              {error}
            </div>
          ) : null}

          <div>
            <label htmlFor="cat-name" className="block text-xs font-medium text-[#4A453F] mb-1">
              {t.categoryNameLabel} <span className="text-rose-600">*</span>
            </label>
            <input
              id="cat-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-sm text-[#141413] focus:outline-none focus:border-[#141413]"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-[#4A453F] mb-1.5">
              {t.categoryImageLabel}{' '}
              <span className="text-[#8C857B] font-normal">({t.optional})</span>
            </span>
            {imageUrl ? (
              <div className="relative w-24 h-24 rounded-xl overflow-hidden border border-[#E8E4DC]">
                <img src={imageUrl} alt="" className="w-full h-full object-cover" />
                <button
                  type="button"
                  onClick={() => setImageUrl('')}
                  aria-label={t.removeImage}
                  className="absolute top-1 end-1 w-6 h-6 rounded-md bg-black/75 text-white flex items-center justify-center"
                >
                  <X size={12} />
                </button>
              </div>
            ) : (
              <label className="min-h-[44px] px-4 rounded-xl border border-dashed border-[#C9C1B4] bg-[#FAF9F6] inline-flex items-center gap-2 text-xs font-medium text-[#4A453F] cursor-pointer hover:bg-[#F3F0EA]">
                <ImagePlus size={16} />
                <span>{t.uploadImage}</span>
                <input type="file" accept="image/*" onChange={handleImagePick} className="sr-only" />
              </label>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="submit"
              disabled={saving || uploadingImage}
              className="flex-1 min-h-[46px] rounded-xl bg-[#141413] text-white text-xs font-semibold hover:bg-[#2A2927] disabled:opacity-60"
            >
              {saving || uploadingImage ? t.loading : t.save}
            </button>
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="min-h-[46px] px-4 rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] text-xs font-medium text-[#4A453F]"
            >
              {t.cancel}
            </button>
          </div>
        </form>
      ) : null}

      {categories.length === 0 ? (
        <div className="bg-white border border-[#E8E4DC] rounded-2xl p-6 text-center space-y-2">
          <FolderOpen size={24} className="mx-auto text-[#8C857B]" />
          <p className="text-xs sm:text-sm text-[#6B655D]">{t.noAdminCategories}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {categories.map((cat) => (
            <div
              key={cat.id}
              className="bg-white border border-[#E8E4DC] rounded-2xl p-3.5 flex items-center gap-3.5"
            >
              <div className="w-14 h-14 rounded-xl overflow-hidden bg-[#F3F0EA] border border-[#E8E4DC] shrink-0">
                <ImageWithFallback
                  src={cat.imageUrl}
                  alt={cat.name}
                  className="w-full h-full object-cover"
                  iconSize={18}
                />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-sm font-semibold text-[#141413] truncate">{cat.name}</h3>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => openEdit(cat)}
                  aria-label={`${t.edit} ${cat.name}`}
                  className="min-w-[40px] min-h-[40px] rounded-xl border border-[#E8E4DC] bg-[#FAF9F6] flex items-center justify-center text-[#141413] hover:bg-[#F3F0EA]"
                >
                  <Edit2 size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(cat)}
                  aria-label={`${t.delete} ${cat.name}`}
                  className="min-w-[40px] min-h-[40px] rounded-xl border border-rose-200 bg-white flex items-center justify-center text-rose-700 hover:bg-rose-50"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
