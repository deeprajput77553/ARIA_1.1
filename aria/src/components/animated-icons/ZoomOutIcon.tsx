import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface ZoomOutIconProps extends AnimatedIconProps {}

export function ZoomOutIcon(props: ZoomOutIconProps) {
    return <AnimatedIcon {...props} iconName="zoom-out" markup={'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/><path class="kinetic-glyph" d="M7.5 10.5h6"/>'} />;
}
