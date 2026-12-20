import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Send, ShoppingBag, Sparkles, Store } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { http } from '../../api/http';
import { getCartSummary, useCartStore } from '../../store/cartStore';
import { Badge, Button, Card, PriceText, Sheet, useToast } from '../../components/ui';

const SUGGESTION_CHIPS = [
  'Rs 120 non-veg filling',
  'biryani + juice',
  'veg dinner for 2 under Rs 250',
  'Rs 150 la nalla saapadu',
];

function parseBudgetHint(text) {
  const m =
    String(text || '').match(/(?:rs\.?|inr|₹)\s*(\d{2,4})/i) ||
    String(text || '').match(/(\d{2,4})\s*(?:rs|inr|rupees?|la|ku)\b/i) ||
    String(text || '').match(/(?:under|below|within|max)\s*(\d{2,4})/i);
  return m ? Number(m[1]) : null;
}

function ComboCard({ combo, budgetHint, onAddToCart, t }) {
  const overAmount =
    !combo.fitsBudget && budgetHint
      ? Math.max(1, Math.round(Number(combo.total) - budgetHint))
      : null;

  return (
    <Card className="p-3 space-y-2.5 border-line bg-white shadow-xs">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-[14px] font-bold text-ink leading-snug">{combo.title}</h3>
          <div className="mt-1 flex flex-wrap gap-1">
            {combo.restaurants.map((r) => (
              <span
                key={r.id}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F6F7F9] border border-line text-[11px] font-medium text-ink"
              >
                <Store className="w-3 h-3 text-accent" aria-hidden="true" />
                {r.name}
              </span>
            ))}
          </div>
        </div>
        <Badge tone={combo.mode === 'window' ? 'accent' : 'neutral'} className="shrink-0 text-[11px]">
          {combo.mode === 'window' ? t('captain.modeWindow') : t('captain.modeCombo')}
        </Badge>
      </div>

      <div className="divide-y divide-line border-y border-line py-1">
        {combo.items.map((it) => (
          <div
            key={`${it.restaurantId}-${it.itemId}`}
            className="py-1 flex items-center justify-between gap-2 text-[12px]"
          >
            <span className="text-ink truncate">
              {it.qty} × {it.name}
            </span>
            <PriceText value={it.price * it.qty} className="text-[12px] shrink-0" />
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <div className="flex items-center gap-2">
          <div>
            <div className="text-[11px] text-muted leading-none">Total</div>
            <PriceText value={combo.total} className="text-[15px] text-ink" />
          </div>
          {combo.fitsBudget ? (
            <Badge tone="success" className="text-[11px]">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              {t('captain.fitsBudget')}
            </Badge>
          ) : (
            <Badge tone="warning" className="text-[11px]">
              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              {overAmount ? t('captain.overBy', { amount: overAmount }) : t('captain.overBudget')}
            </Badge>
          )}
        </div>

        <Button
          size="sm"
          onClick={() => onAddToCart(combo)}
          className="shrink-0"
        >
          <ShoppingBag className="w-3.5 h-3.5" aria-hidden="true" />
          {t('captain.addToCart')}
        </Button>
      </div>
    </Card>
  );
}

export function CaptainPage() {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const cartItems = useCartStore((s) => s.items);
  const activeSquad = useCartStore((s) => s.activeSquad);
  const replaceCart = useCartStore((s) => s.replaceCart);
  const { totalItems: cartCount } = getCartSummary(cartItems);

  const initialBudgetParam = searchParams.get('budget');
  const [input, setInput] = useState(
    initialBudgetParam ? `Cheaper swap under Rs ${initialBudgetParam}` : ''
  );
  const [pendingCombo, setPendingCombo] = useState(null);
  const [isDemoData, setIsDemoData] = useState(false);
  const [messages, setMessages] = useState([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Vanakkam! Tell me your budget and craving (e.g. "Rs 180, biryani + juice" or "Rs 150 la nalla saapadu"), and I will build up to 3 combos from nearby approved kitchens within 1.5 km.',
      combos: [],
      budgetHint: null,
    },
  ]);

  const scrollAnchorRef = useRef(null);

  const autoRanBudgetRef = useRef(false);

  useEffect(() => {
    scrollAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  useEffect(() => {
    if (initialBudgetParam && !autoRanBudgetRef.current) {
      autoRanBudgetRef.current = true;
      const prompt = `Cheaper swap under Rs ${initialBudgetParam}`;
      setInput('');
      setMessages((prev) => [
        ...prev,
        { id: `user-budget-${Date.now()}`, role: 'user', text: prompt, combos: [] },
      ]);
      chatMut.mutate({
        text: prompt,
        history: [],
        budgetHint: Number(initialBudgetParam) || null,
      });
    }
  }, [initialBudgetParam]);

  const chatMut = useMutation({
    mutationFn: async ({ text, history }) => {
      const res = await http.post('/captain/chat', { message: text, history });
      return res.data;
    },
    onSuccess: (data, variables) => {
      if (data.demoData !== undefined) {
        setIsDemoData(Boolean(data.demoData));
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `assistant-${Date.now()}`,
          role: 'assistant',
          text: data.message,
          combos: data.combos || [],
          budgetHint: variables.budgetHint,
        },
      ]);
    },
    onError: (err) => {
      const msg = err?.response?.data?.error?.message || 'Captain could not reach menus right now.';
      showToast(msg, 'error');
      setMessages((prev) => [
        ...prev,
        {
          id: `error-${Date.now()}`,
          role: 'assistant',
          text: msg,
          combos: [],
          budgetHint: null,
        },
      ]);
    },
  });

  const sendMessage = (rawText) => {
    const trimmed = String(rawText || '').trim();
    if (!trimmed || chatMut.isPending) return;

    const historyPayload = messages
      .filter((m) => m.id !== 'welcome')
      .slice(-6)
      .map((m) => ({
        role: m.role,
        content: m.text,
      }));

    setMessages((prev) => [
      ...prev,
      {
        id: `user-${Date.now()}`,
        role: 'user',
        text: trimmed,
        combos: [],
      },
    ]);
    setInput('');
    chatMut.mutate({
      text: trimmed,
      history: historyPayload,
      budgetHint: parseBudgetHint(trimmed),
    });
  };

  const applyComboToCart = async (combo) => {
    const restNames = new Map((combo.restaurants || []).map((r) => [Number(r.id), r.name]));
    const mapped = (combo.items || []).map((it) => ({
      restaurantId: Number(it.restaurantId),
      restaurantName: restNames.get(Number(it.restaurantId)) || '',
      itemId: Number(it.itemId),
      name: it.name,
      price: Number(it.price),
      isVeg: true,
      qty: Number(it.qty || 1),
    }));
    replaceCart(mapped);
    if (activeSquad?.id) {
      try {
        await http.put(`/squads/${activeSquad.id}/my-items`, {
          items: mapped.map((it) => ({
            restaurantId: it.restaurantId,
            itemId: it.itemId,
            qty: it.qty,
          })),
        });
        showToast(`Added to ${activeSquad.name}`, 'success');
        navigate(`/app/squad/${activeSquad.id}`);
        return;
      } catch {
        // Fallback to standard toast/route if sync errors
      }
    }
    showToast(t('captain.addedToast'), 'success');
    navigate('/app/cart');
  };

  const handleRequestAddToCart = (combo) => {
    if (cartItems.length > 0) {
      setPendingCombo(combo);
      return;
    }
    applyComboToCart(combo);
  };

  return (
    <div className="flex flex-col min-h-[calc(100vh-120px)] bg-[#F8F9FA]">
      {/* Header banner */}
      <div className="bg-tint border-b border-accent/20 px-4 py-3 flex items-center gap-2.5">
        <div className="w-8 h-8 rounded-full bg-accent text-white flex items-center justify-center shrink-0">
          <Sparkles className="w-4 h-4" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h1 className="text-[16px] font-bold text-ink leading-tight">{t('captain.title')}</h1>
            {isDemoData && (
              <Badge tone="warning" className="text-[10px] shrink-0">
                Demo data
              </Badge>
            )}
          </div>
          <p className="text-[12px] text-muted truncate">{t('captain.subtitle')}</p>
        </div>
      </div>

      {/* Suggestion Chips */}
      <div className="px-4 py-2.5 bg-white border-b border-line flex gap-2 overflow-x-auto no-scrollbar">
        {SUGGESTION_CHIPS.map((chip) => (
          <button
            key={chip}
            type="button"
            disabled={chatMut.isPending}
            onClick={() => sendMessage(chip)}
            className="shrink-0 px-3 py-1.5 rounded-full border border-line bg-[#F6F7F9] hover:border-accent hover:bg-tint text-[12px] font-medium text-ink transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {chip}
          </button>
        ))}
      </div>

      {/* Chat Thread */}
      <div className="flex-1 p-4 space-y-4 pb-24">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'} space-y-2.5`}
          >
            <div
              className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-[14px] leading-relaxed shadow-xs ${
                msg.role === 'user'
                  ? 'bg-accentSolid text-white rounded-br-sm'
                  : 'bg-white border border-line text-ink rounded-bl-sm'
              }`}
            >
              {msg.text}
            </div>

            {msg.combos && msg.combos.length > 0 && (
              <div className="w-full space-y-2.5">
                {msg.combos.map((combo, idx) => (
                  <ComboCard
                    key={`${msg.id}-combo-${idx}`}
                    combo={combo}
                    budgetHint={msg.budgetHint}
                    onAddToCart={handleRequestAddToCart}
                    t={t}
                  />
                ))}
              </div>
            )}
          </div>
        ))}

        {chatMut.isPending && (
          <div className="flex items-start">
            <div className="bg-white border border-line rounded-2xl rounded-bl-sm px-3.5 py-2.5 flex items-center gap-2 text-[12px] text-muted shadow-xs">
              <span className="inline-flex gap-1" aria-hidden="true">
                <span className="w-1.5 h-1.5 rounded-full bg-accent animate-bounce" />
                <span className="w-1.5 h-1.5 rounded-full bg-accent animate-bounce [animation-delay:120ms]" />
                <span className="w-1.5 h-1.5 rounded-full bg-accent animate-bounce [animation-delay:240ms]" />
              </span>
              <span>{t('captain.thinking')}</span>
            </div>
          </div>
        )}

        <div ref={scrollAnchorRef} />
      </div>

      {/* Chat Input Bar above bottom nav */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage(input);
        }}
        className="sticky bottom-0 w-full z-20 bg-white border-t border-line px-3 py-2.5 flex items-center gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={t('captain.placeholder')}
          aria-label={t('captain.placeholder')}
          disabled={chatMut.isPending}
          className="flex-1 px-3 py-2 rounded-xl border border-line text-[14px] text-ink bg-[#F8F9FA] focus:bg-white focus:outline-none focus:border-accent"
        />
        <Button
          type="submit"
          size="md"
          disabled={!input.trim() || chatMut.isPending}
          aria-label={t('captain.send')}
        >
          <Send className="w-4 h-4" aria-hidden="true" />
        </Button>
      </form>

      {/* Replace Cart Confirmation Sheet */}
      <Sheet
        open={Boolean(pendingCombo)}
        onClose={() => setPendingCombo(null)}
        title={t('captain.replaceTitle')}
      >
        <div className="space-y-4">
          <p className="text-[14px] text-muted">
            {t('captain.replaceDesc', { count: cartCount })}
          </p>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setPendingCombo(null)}
            >
              {t('captain.cancel')}
            </Button>
            <Button
              className="flex-1"
              onClick={() => {
                const chosen = pendingCombo;
                setPendingCombo(null);
                if (chosen) applyComboToCart(chosen);
              }}
            >
              {t('captain.replaceConfirm')}
            </Button>
          </div>
        </div>
      </Sheet>
    </div>
  );
}
