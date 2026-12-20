import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export const useCartStore = create(
  persist(
    (set, get) => ({
      items: [],
      activeSquad: null,

      setActiveSquad: (squad) => set({ activeSquad: squad || null }),
      clearActiveSquad: () => set({ activeSquad: null }),

      addItem: ({ restaurantId, restaurantName, itemId, name, price, isVeg = true }) => {
        const current = get().items;
        const distinctRestIds = new Set(current.map((i) => Number(i.restaurantId)));
        const rId = Number(restaurantId);
        const iId = Number(itemId);

        if (!distinctRestIds.has(rId) && distinctRestIds.size >= 3) {
          return { ok: false, reason: 'MAX_3_RESTAURANTS' };
        }

        const existing = current.find(
          (i) => Number(i.itemId) === iId && Number(i.restaurantId) === rId
        );
        if (existing) {
          set({
            items: current.map((i) =>
              Number(i.itemId) === iId && Number(i.restaurantId) === rId
                ? { ...i, qty: i.qty + 1 }
                : i
            ),
          });
        } else {
          set({
            items: [
              ...current,
              {
                restaurantId: rId,
                restaurantName: restaurantName || '',
                itemId: iId,
                name,
                price: Number(price),
                isVeg: Boolean(isVeg),
                qty: 1,
              },
            ],
          });
        }
        return { ok: true };
      },

      increment: (itemId) => {
        const iId = Number(itemId);
        set({
          items: get().items.map((i) =>
            Number(i.itemId) === iId ? { ...i, qty: i.qty + 1 } : i
          ),
        });
      },

      decrement: (itemId) => {
        const iId = Number(itemId);
        set({
          items: get()
            .items.map((i) =>
              Number(i.itemId) === iId ? { ...i, qty: i.qty - 1 } : i
            )
            .filter((i) => i.qty > 0),
        });
      },

      clearCart: () => set({ items: [] }),

      replaceCart: (newItems = []) => {
        set({
          items: newItems.map((it) => ({
            restaurantId: Number(it.restaurantId),
            restaurantName: it.restaurantName || '',
            itemId: Number(it.itemId),
            name: it.name,
            price: Number(it.price),
            isVeg: it.isVeg === undefined ? true : Boolean(it.isVeg),
            qty: Math.max(1, Number(it.qty || 1)),
          })),
        });
      },
    }),
    {
      name: 'cg_cart_v1',
      partialize: (state) => ({ items: state.items }),
    }
  )
);

export function getCartSummary(items) {
  const totalItems = items.reduce((sum, i) => sum + Number(i.qty), 0);
  const distinctRestaurants = new Set(items.map((i) => Number(i.restaurantId))).size;
  const subtotal = Math.round(items.reduce((sum, i) => sum + Number(i.price) * Number(i.qty), 0) * 100) / 100;
  return { totalItems, distinctRestaurants, subtotal };
}
