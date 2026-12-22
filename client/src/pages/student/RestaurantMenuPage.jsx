import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, Layers, Minus, Plus, Utensils } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { http } from '../../api/http';
import { useCartStore } from '../../store/cartStore';
import { getFoodSpritePosition } from '../../utils/foodSprites';
import { Badge, Card, EmptyState, PriceText, Skeleton, StatusChip, useToast } from '../../components/ui';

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

  const spritePos = getFoodSpritePosition({
    id,
    name: menuData?.restaurantName || '',
    cuisine: items.map((x) => x.category).join(' '),
  });

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => navigate('/app/home')}
          aria-label={t('common.back')}
          className="w-10 h-10 rounded-xl border border-line bg-white hover:bg-[#F3F4F5] grid place-items-center shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#244F42]"
        >
          <ChevronLeft className="w-5 h-5 text-ink" />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h1 className="text-[20px] font-extrabold tracking-[-0.5px] text-ink truncate">
              {menuData?.restaurantName || t('common.loading')}
            </h1>
            {(menuData?.demoData ||
              menuData?.source === 'mock_fallback' ||
              menuData?.source === 'db_fallback') && (
              <StatusChip color="green" className="!py-0.5 !px-2 !text-[11px]">
                Demo data
              </StatusChip>
            )}
          </div>
          <div className="text-[12px] text-muted">{items.length} dishes</div>
        </div>
      </div>

      {/* Appetizing Sprite Header Banner */}
      <div
        className="h-24 rounded-[18px] cg-food-sprite relative overflow-hidden border border-cardLine"
        style={{ backgroundPosition: spritePos }}
      >
        <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" />
        <div className="absolute bottom-2.5 left-3 flex items-center gap-2">
          <StatusChip color="green" className="!bg-white/95">
            {t('home.inWindow')}
          </StatusChip>
        </div>
      </div>

      {/* Sticky Combo Partner Hint matching .hint in style.css */}
      {topPartner && (
        <div className="sticky top-[74px] z-10">
          <Link
            to={`/app/restaurant/${topPartner.id}`}
            className="flex items-center gap-2 px-3.5 py-3 rounded-[14px] bg-tint border border-accent/20 text-[13px] font-semibold text-ink hover:brightness-95"
          >
            <Layers className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
            <span>{t('menu.comboHint', { partner: topPartner.name })}</span>
          </Link>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4].map((k) => (
            <Card key={k} className="p-4 space-y-2">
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
        <div className="space-y-4">
          {Object.entries(grouped).map(([category, catItems]) => (
            <Card key={category} className="p-4 space-y-1">
              <div className="flex items-center justify-between pb-2">
                <h2 className="text-[16px] font-bold text-ink">{category}</h2>
                <Badge tone="neutral">{catItems.length}</Badge>
              </div>

              <div className="divide-y divide-[#EEEEEE]">
                {catItems.map((item) => {
                  const inCart = itemsInCart.find(
                    (c) => Number(c.itemId) === Number(item.id) && Number(c.restaurantId) === Number(id)
                  );
                  const qty = inCart?.qty || 0;

                  return (
                    <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 text-[14px] font-medium text-ink">
                          <span
                            aria-label={item.is_veg ? t('menu.veg') : t('menu.nonVeg')}
                            className={`font-bold text-[12px] shrink-0 ${
                              item.is_veg ? 'text-success' : 'text-[#995534]'
                            }`}
                          >
                            {item.is_veg ? '●' : '▲'}
                          </span>
                          <span className="truncate">{item.name}</span>
                        </div>
                        <PriceText value={item.price} className="text-[14px] font-bold block" />
                      </div>

                      {!item.available ? (
                        <span className="text-[12px] text-muted">{t('menu.unavailable')}</span>
                      ) : qty === 0 ? (
                        <button
                          type="button"
                          onClick={() => handleAdd(item)}
                          className="shrink-0 inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-accentSolid text-white hover:bg-accentHover text-[13px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#244F42]"
                        >
                          <Plus className="w-4 h-4" aria-hidden="true" />
                          {t('menu.add')}
                        </button>
                      ) : (
                        <div className="shrink-0 inline-flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => decrement(item.id)}
                            aria-label={`Remove one ${item.name}`}
                            className="w-9 h-9 rounded-xl border border-line bg-white flex items-center justify-center text-ink hover:bg-[#F3F4F5]"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <span className="text-[14px] font-bold text-ink min-w-[16px] text-center">
                            {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => increment(item.id)}
                            aria-label={`Add one more ${item.name}`}
                            className="w-9 h-9 rounded-xl bg-accentSolid text-white flex items-center justify-center hover:bg-accentHover"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
