import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface ExternalLinkIconProps extends AnimatedIconProps {}

export function ExternalLinkIcon(props: ExternalLinkIconProps) {
    return <AnimatedIcon {...props} iconName="external-link" markup={'<path d="M13 5h6v6"/><path class="kinetic-glyph" d="m19 5-9 9"/><path d="M18 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'} />;
}
