import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface ZoomInIconProps extends AnimatedIconProps {}

export function ZoomInIcon(props: ZoomInIconProps) {
    return <AnimatedIcon {...props} iconName="zoom-in" markup={'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/><path class="kinetic-glyph" d="M10.5 7.5v6M7.5 10.5h6"/>'} />;
}
