import { useNavigate } from 'react-router-dom';
import { ShoppingBag, ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getCartSummary, useCartStore } from '../store/cartStore';

export function FloatingCartBar() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const items = useCartStore((s) => s.items);
  const { totalItems, distinctRestaurants, subtotal } = getCartSummary(items);

  if (totalItems === 0) return null;

  const formattedTotal = subtotal % 1 === 0 ? String(subtotal) : subtotal.toFixed(2);

  return (
    <div className="fixed bottom-[78px] left-1/2 -translate-x-1/2 z-30 w-full max-w-[390px] px-3.5 pointer-events-none">
      <button
        type="button"
        onClick={() => navigate('/app/cart')}
        className="pointer-events-auto w-full py-3.5 px-4 rounded-[14px] bg-accentSolid hover:bg-accentHover text-white shadow-[0_4px_22px_rgba(0,0,0,0.16)] flex items-center justify-between gap-2 text-[13px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-dark"
      >
        <div className="flex items-center gap-2 min-w-0">
          <ShoppingBag className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="truncate">
            {t('cart.barSummary', {
              count: totalItems,
              items: totalItems,
              restaurants: distinctRestaurants,
              total: formattedTotal,
            })}
          </span>
        </div>
        <span className="shrink-0 inline-flex items-center gap-1 font-bold">
          {t('cart.viewCart')}
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </span>
      </button>
    </div>
  );
}
