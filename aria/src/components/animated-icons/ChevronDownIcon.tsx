import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface ChevronDownIconProps extends AnimatedIconProps {}

export function ChevronDownIcon(props: ChevronDownIconProps) {
    return <AnimatedIcon {...props} iconName="chevron-down" markup={'<path class="kinetic-glyph" d="m6 9 6 6 6-6"/>'} />;
}
