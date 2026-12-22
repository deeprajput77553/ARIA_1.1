import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface PlayIconProps extends AnimatedIconProps {}

export function PlayIcon(props: PlayIconProps) {
    return <AnimatedIcon {...props} iconName="play" markup={'<path class="kinetic-glyph" d="m8 5 12 7-12 7z"/>'} />;
}
