import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Layers, Minus, Plus, Utensils } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { http } from '../../api/http';
import { useCartStore } from '../../store/cartStore';
import { Badge, Card, EmptyState, PriceText, Skeleton, useToast } from '../../components/ui';

export function RestaurantMenuPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { showToast } = useToast();

  const itemsInCart = useCartStore((s) => s.items);
  const addItem = useCartStore((s) => s.addItem);
  const increment = useCartStore((s) => s.increment);
  const decrement = useCartStore((s) => s.decrement);

  const { data: menuData, isLoading } = useQuery({
    queryKey: ['restaurant-menu', id],
    queryFn: async () => (await http.get(`/restaurants/${id}/menu`)).data,
  });

  const { data: partnerData } = useQuery({
    queryKey: ['restaurant-combo-partners', id],
    queryFn: async () => (await http.get(`/restaurants/${id}/combo-partners`)).data,
  });

  const items = menuData?.items || [];
  const partners = partnerData?.partners || [];
  const topPartner = partners[0];

  // Group items by category
  const grouped = items.reduce((acc, item) => {
    const cat = item.category || 'Menu';
    if (!acc[cat]) acc[cat] = [];
    acc[cat].push(item);
    return acc;
  }, {});

  const handleAdd = (item) => {
    const result = addItem({
      restaurantId: Number(id),
      restaurantName: menuData?.restaurantName || '',
      itemId: item.id,
      name: item.name,
      price: item.price,
      isVeg: item.is_veg,
    });
    if (!result.ok && result.reason === 'MAX_3_RESTAURANTS') {
      showToast(t('menu.maxRestaurantsBlocked'), 'warning');
    }
  };

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => navigate('/app/home')}
          aria-label={t('common.back')}
          className="p-1.5 rounded-lg border border-line bg-white hover:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <ArrowLeft className="w-4 h-4 text-ink" />
        </button>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-[18px] font-bold text-ink truncate">
              {menuData?.restaurantName || t('common.loading')}
            </h1>
            {(menuData?.demoData ||
              menuData?.source === 'mock_fallback' ||
              menuData?.source === 'db_fallback') && (
              <Badge tone="warning" className="text-[10px] shrink-0">
                Demo data
              </Badge>
            )}
          </div>
          <div className="text-[12px] text-muted">{items.length} dishes</div>
        </div>
      </div>

      {/* Sticky Combo Partner Hint */}
      {topPartner && (
        <div className="sticky top-[58px] z-10">
          <Link
            to={`/app/restaurant/${topPartner.id}`}
            className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-tint border border-accent/30 text-[12px] font-semibold text-accent shadow-xs hover:border-accent"
          >
            <Layers className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{t('menu.comboHint', { partner: topPartner.name })}</span>
          </Link>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4].map((k) => (
            <Card key={k} className="p-3.5 space-y-2">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-4 w-20" />
            </Card>
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Utensils}
          title={t('menu.emptyTitle')}
          hint={t('menu.emptyHint')}
        />
      ) : (
        <div className="space-y-5">
          {Object.entries(grouped).map(([category, catItems]) => (
            <section key={category} className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-[16px] font-bold text-ink">{category}</h2>
                <Badge tone="neutral">{catItems.length}</Badge>
              </div>

              <Card className="divide-y divide-line overflow-hidden">
                {catItems.map((item) => {
                  const inCart = itemsInCart.find(
                    (c) => Number(c.itemId) === Number(item.id) && Number(c.restaurantId) === Number(id)
                  );
                  const qty = inCart?.qty || 0;

                  return (
                    <div key={item.id} className="p-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2">
                          <span
                            aria-label={item.is_veg ? t('menu.veg') : t('menu.nonVeg')}
                            className={`w-3.5 h-3.5 rounded-sm border flex items-center justify-center shrink-0 ${
                              item.is_veg ? 'border-success' : 'border-accent'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                item.is_veg ? 'bg-success' : 'bg-accent'
                              }`}
                            />
                          </span>
                          <span className="text-[14px] font-medium text-ink">{item.name}</span>
                        </div>
                        <PriceText value={item.price} className="text-[14px] block" />
                      </div>

                      {!item.available ? (
                        <span className="text-[12px] text-muted">{t('menu.unavailable')}</span>
                      ) : qty === 0 ? (
                        <button
                          type="button"
                          onClick={() => handleAdd(item)}
                          className="shrink-0 px-3.5 py-1.5 rounded-lg border border-accent text-accent hover:bg-tint text-[12px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        >
                          + {t('menu.add')}
                        </button>
                      ) : (
                        <div className="shrink-0 inline-flex items-center gap-2 rounded-lg border border-accent bg-tint/50 px-1.5 py-1">
                          <button
                            type="button"
                            onClick={() => decrement(item.id)}
                            aria-label={`Remove one ${item.name}`}
                            className="w-6 h-6 rounded bg-white border border-line flex items-center justify-center text-ink hover:border-accent"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="text-[13px] font-bold text-ink min-w-[16px] text-center">
                            {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => increment(item.id)}
                            aria-label={`Add one more ${item.name}`}
                            className="w-6 h-6 rounded bg-white border border-line flex items-center justify-center text-ink hover:border-accent"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </Card>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
