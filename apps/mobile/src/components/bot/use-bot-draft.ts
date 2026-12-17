import { BotAppearance, type Bot, type RouteBody, type ToolGroup } from '@bibubots/shared';
import { useEffect, useMemo, useState } from 'react';

import { haptic } from '@/lib/haptics';
import { api, errorText } from '@/lib/session';
import { showToast, upsertBot } from '@/lib/store';

/**
 * The editable part of a bot profile. Model, instructions, own box and archive apply immediately
 * (sheets / own screens); name, role, description, look and tools collect into one save.
 */
export interface Draft {
  name: string;
  role: string;
  description: string;
  toolGroups: ToolGroup[];
  appearance: BotAppearance;
}

export const draftOf = (b: Bot): Draft => ({
  name: b.name,
  role: b.role,
  description: b.description,
  toolGroups: [...b.toolGroups],
  appearance: BotAppearance.parse(b.appearance),
});

type BotPatch = RouteBody<'PATCH /api/bots/:id'>;

function diff(bot: Bot, d: Draft): BotPatch {
  const out: BotPatch = {};
  const base = draftOf(bot);
  if (d.name.trim() !== base.name) out.name = d.name.trim();
  if (d.role !== base.role) out.role = d.role;
  if (d.description !== base.description) out.description = d.description;
  if ([...d.toolGroups].sort().join() !== [...base.toolGroups].sort().join()) out.toolGroups = d.toolGroups;
  if (JSON.stringify(d.appearance) !== JSON.stringify(base.appearance)) out.appearance = d.appearance;
  return out;
}

export function useBotDraft(bot: Bot | undefined) {
  const [draft, setDraft] = useState<Draft | null>(bot ? draftOf(bot) : null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // Adopt server changes while there are no local edits.
    if (bot && (!draft || Object.keys(diff(bot, draft)).length === 0)) setDraft(draftOf(bot));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bot]);

  const changes = useMemo(() => (bot && draft ? diff(bot, draft) : {}), [bot, draft]);
  const dirty = Object.keys(changes).length > 0;
  const update = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const reset = () => {
    if (bot) setDraft(draftOf(bot));
    haptic.select();
  };

  async function save() {
    if (!bot || !dirty) return;
    if (changes.name !== undefined && !changes.name) {
      haptic.warn();
      showToast('warning', 'Der Name darf nicht leer sein.');
      return;
    }
    setSaving(true);
    try {
      const updated = await api().call('PATCH /api/bots/:id', { params: { id: bot.id }, body: changes });
      upsertBot(updated);
      setDraft(draftOf(updated));
      haptic.success();
      showToast('success', 'Gespeichert');
    } catch (e) {
      haptic.warn();
      showToast('error', errorText(e));
    } finally {
      setSaving(false);
    }
  }

  return { draft, update, dirty, reset, save, saving };
}

/** Immediate bot change (own box, archive …) with haptic + toast. */
export async function patchBot(bot: Bot, body: BotPatch, done?: (b: Bot) => string) {
  try {
    const updated = await api().call('PATCH /api/bots/:id', { params: { id: bot.id }, body });
    upsertBot(updated);
    haptic.success();
    if (done) showToast('success', done(updated));
    return updated;
  } catch (e) {
    haptic.warn();
    showToast('error', errorText(e));
    return null;
  }
}
