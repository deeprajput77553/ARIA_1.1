import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface MousePointerClickIconProps extends AnimatedIconProps {}

export function MousePointerClickIcon(props: MousePointerClickIconProps) {
    return <AnimatedIcon {...props} iconName="mouse-pointer-click" markup={'<path class="kinetic-glyph" d="m5 3 14 10-7 1-3 7z"/><path d="m13 14 5 6M19 4v3M21 5l-2 2M21 10h-3"/>'} />;
}
