import { useState } from 'react';
import { Minus, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { ApiError, api } from '../lib/api.ts';
import { computeCartTotals, formatCurrencyJOD, getCartProductQuantities } from '../lib/commerce.ts';
import { ImageWithFallback } from './ImageWithFallback.tsx';

interface CartViewProps {
  onBrowseStore: () => void;
  onProceedToCheckout: () => void;
}

export function CartView({ onBrowseStore, onProceedToCheckout }: CartViewProps) {
  const { lang, t, cart, setCart, showToast } = useApp();
  const [busyItemId, setBusyItemId] = useState<number | null>(null);

  const totals = computeCartTotals(cart);
  const productQuantities = getCartProductQuantities(cart);

  const handleUpdateQuantity = async (itemId: number, nextQty: number) => {
    setBusyItemId(itemId);
    try {
      const res = await api.updateCartItem(itemId, nextQty);
      setCart(res.items);
    } catch (err) {
      if (err instanceof ApiError && err.errorCode === 'EXCEEDS_STOCK') {
        showToast(t.exceedsStockErr);
      } else {
        showToast(t.errGeneric);
      }
    } finally {
      setBusyItemId(null);
    }
  };

  const handleRemove = async (itemId: number) => {
    setBusyItemId(itemId);
    try {
      const res = await api.removeCartItem(itemId);
      setCart(res.items);
    } catch {
      showToast(t.errGeneric);
    } finally {
      setBusyItemId(null);
    }
  };

  if (cart.length === 0) {
    return (
      <div className="space-y-4 pb-4">
        <h2 className="text-lg font-bold text-[#141413]">{t.cartTitle}</h2>
        <div className="bg-white border border-[#E8E4DC] rounded-2xl p-6 text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-[#F3F0EA] text-[#6B655D] flex items-center justify-center">
            <ShoppingBag size={22} />
          </div>
          <h3 className="text-base font-semibold text-[#141413]">{t.emptyCartTitle}</h3>
          <p className="text-xs sm:text-sm text-[#6B655D] max-w-sm mx-auto leading-relaxed">
            {t.emptyCartBody}
          </p>
          <div className="pt-1">
            <button
              type="button"
              onClick={onBrowseStore}
              className="min-h-[44px] px-5 rounded-xl bg-[#141413] text-white text-xs font-semibold hover:bg-[#2A2927] transition-colors"
            >
              {t.browseStore}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-6">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-[#141413]">{t.cartTitle}</h2>
        <span className="text-xs text-[#787168] tabular-nums">
          {totals.totalQuantity} {t.productsCount}
        </span>
      </div>

      {totals.hasUnavailableItems ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800"
        >
          {t.cartHasUnavailable}
        </div>
      ) : null}

      <div className="space-y-3">
        {cart.map((item) => {
          const optionEntries = Object.entries(item.selectedOptions);
          const isBusy = busyItemId === item.id;
          const totalForProduct = productQuantities.get(item.productId) ?? item.quantity;
          const productStock = item.productStockQuantity;
          const exceedsProductStock = productStock !== undefined && totalForProduct > productStock;
          const exceedsStock = item.availableStock < item.quantity || exceedsProductStock;
          const remainingProductStock =
            productStock !== undefined
              ? Math.max(0, productStock - totalForProduct)
              : Number.POSITIVE_INFINITY;
          const effectiveMaxDisplay =
            productStock !== undefined
              ? Math.min(item.availableStock, productStock)
              : item.availableStock;

          return (
            <div
              key={item.id}
              className="bg-white border border-[#E8E4DC] rounded-2xl p-3.5 flex gap-3.5 items-start"
            >
              <div className="w-20 h-20 rounded-xl overflow-hidden bg-[#F3F0EA] border border-[#E8E4DC] shrink-0">
                <ImageWithFallback
                  src={item.productImage}
                  alt={item.productName}
                  className="w-full h-full object-cover"
                  iconSize={20}
                />
              </div>

              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#141413] line-clamp-2">
                    {item.productName}
                  </h3>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleRemove(item.id)}
                    aria-label={`${t.remove} ${item.productName}`}
                    className="min-w-[36px] min-h-[36px] -mt-1 -me-1 flex items-center justify-center rounded-lg text-[#787168] hover:text-rose-700 hover:bg-rose-50 transition-colors shrink-0"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>

                {optionEntries.length > 0 ? (
                  <p className="text-xs text-[#787168]">
                    {optionEntries.map(([k, v]) => `${k}: ${v}`).join(' · ')}
                  </p>
                ) : null}

                {!item.isAvailable || item.availableStock <= 0 ? (
                  <p className="text-xs font-medium text-rose-700">{t.unavailable}</p>
                ) : exceedsStock ? (
                  <p className="text-xs font-medium text-rose-700">
                    {t.exceedsStockErr} ({effectiveMaxDisplay} {t.unitsLeft})
                  </p>
                ) : null}

                <div className="pt-1 flex items-center justify-between gap-2">
                  <div>
                    <span className="font-mono-num text-sm font-semibold text-[#141413] block">
                      {formatCurrencyJOD(item.price * item.quantity, lang)}
                    </span>
                    {item.hasActiveDiscount ? (
                      <span className="font-mono-num text-[11px] text-[#8C857B] line-through block">
                        {formatCurrencyJOD(item.originalPrice * item.quantity, lang)}
                      </span>
                    ) : null}
                  </div>

                  <div className="inline-flex items-center border border-[#E8E4DC] rounded-xl bg-[#FAF9F6]">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleUpdateQuantity(item.id, item.quantity - 1)}
                      aria-label={`Decrease quantity of ${item.productName}`}
                      className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#141413] hover:bg-[#F3F0EA] rounded-s-xl disabled:opacity-50"
                    >
                      <Minus size={14} />
                    </button>
                    <span className="w-8 text-center font-mono-num text-xs font-semibold">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      disabled={
                        isBusy ||
                        !item.isAvailable ||
                        item.quantity >= item.availableStock ||
                        remainingProductStock <= 0
                      }
                      onClick={() => handleUpdateQuantity(item.id, item.quantity + 1)}
                      aria-label={`Increase quantity of ${item.productName}`}
                      className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#141413] hover:bg-[#F3F0EA] rounded-e-xl disabled:opacity-40"
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Cart Summary Card */}
      <div className="bg-white border border-[#E8E4DC] rounded-2xl p-4 space-y-4">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-[#6B655D]">{t.totalAmount}</span>
          <span className="font-mono-num text-lg font-bold text-[#141413]">
            {formatCurrencyJOD(totals.totalAmount, lang)}
          </span>
        </div>

        <button
          type="button"
          disabled={totals.hasUnavailableItems}
          onClick={onProceedToCheckout}
          className="w-full min-h-[48px] rounded-xl bg-[#141413] text-white text-sm font-semibold hover:bg-[#2A2927] active:scale-[0.99] transition-all disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {t.proceedToCheckout}
        </button>
      </div>
    </div>
  );
}
