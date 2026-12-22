import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface MemoryIconProps extends AnimatedIconProps {}

export function MemoryIcon(props: MemoryIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="memory"
            markup={"<rect class=\"mm-b\" x=\"6.5\" y=\"6.5\" width=\"11\" height=\"11\" rx=\"2.5\"/><rect class=\"mm-c fa\" x=\"10\" y=\"10\" width=\"4\" height=\"4\" rx=\"1\"/><path class=\"mm-p ac\" d=\"M9.5 3v3.5M14.5 3v3.5M9.5 17.5V21M14.5 17.5V21M3 9.5h3.5M3 14.5h3.5M17.5 9.5H21M17.5 14.5H21\"/>"}
        />
    );
}
