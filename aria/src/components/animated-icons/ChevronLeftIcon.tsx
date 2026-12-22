import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface ChevronLeftIconProps extends AnimatedIconProps {}

export function ChevronLeftIcon(props: ChevronLeftIconProps) {
    return <AnimatedIcon {...props} iconName="chevron-left" markup={'<path class="kinetic-glyph" d="m15 18-6-6 6-6"/>'} />;
}
