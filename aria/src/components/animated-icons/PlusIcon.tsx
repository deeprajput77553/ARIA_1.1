import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface PlusIconProps extends AnimatedIconProps {}

export function PlusIcon(props: PlusIconProps) {
    return <AnimatedIcon {...props} iconName="plus" markup={'<path class="kinetic-glyph" d="M12 5v14M5 12h14"/>'} />;
}
