import type { UiLeaf } from '@bibubots/shared';

import { BadgesBlock, DividerBlock, HeadingBlock, ImageBlock, KvBlock, LinkBlock, ProgressBlock, StatBlock, TextBlock } from './basic';
import { ButtonsBlock } from './buttons';
import { ChartBlock } from './chart';
import { FormBlock } from './form';
import { EmailsBlock, ListBlock, TableBlock } from './list';
import { ContactBlock, EventBlock } from './people';
import { WeatherBlock } from './weather';

/** One leaf block of a card. Unknown types (newer server) render nothing. */
export function UiLeafView({ b }: { b: UiLeaf }) {
  switch (b.type) {
    case 'text':
      return <TextBlock b={b} />;
    case 'heading':
      return <HeadingBlock b={b} />;
    case 'divider':
      return <DividerBlock />;
    case 'badges':
      return <BadgesBlock b={b} />;
    case 'kv':
      return <KvBlock b={b} />;
    case 'stat':
      return <StatBlock b={b} />;
    case 'progress':
      return <ProgressBlock b={b} />;
    case 'list':
      return <ListBlock b={b} />;
    case 'table':
      return <TableBlock b={b} />;
    case 'chart':
      return <ChartBlock b={b} />;
    case 'contact':
      return <ContactBlock b={b} />;
    case 'weather':
      return <WeatherBlock b={b} />;
    case 'event':
      return <EventBlock b={b} />;
    case 'emails':
      return <EmailsBlock b={b} />;
    case 'link':
      return <LinkBlock b={b} />;
    case 'image':
      return <ImageBlock b={b} />;
    case 'buttons':
      return <ButtonsBlock b={b} />;
    case 'form':
      return <FormBlock b={b} />;
    default:
      return null;
  }
}
