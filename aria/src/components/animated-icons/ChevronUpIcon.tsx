import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface ChevronUpIconProps extends AnimatedIconProps {}

export function ChevronUpIcon(props: ChevronUpIconProps) {
    return <AnimatedIcon {...props} iconName="chevron-up" markup={'<path class="kinetic-glyph" d="m6 15 6-6 6 6"/>'} />;
}
