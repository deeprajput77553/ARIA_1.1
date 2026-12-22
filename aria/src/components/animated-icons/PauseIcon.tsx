import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface PauseIconProps extends AnimatedIconProps {}

export function PauseIcon(props: PauseIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="pause"
            markup={"<circle cx=\"12\" cy=\"12\" r=\"9\"/><path class=\"ps-a ac\" d=\"M9.5 8.5v7\"/><path class=\"ps-b ac\" d=\"M14.5 8.5v7\"/>"}
        />
    );
}
