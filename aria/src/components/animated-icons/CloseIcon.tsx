import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface CloseIconProps extends AnimatedIconProps {}

export function CloseIcon(props: CloseIconProps) {
    return <AnimatedIcon {...props} iconName="close" markup={'<path class="kinetic-glyph" d="m18 6-12 12M6 6l12 12"/>'} />;
}
