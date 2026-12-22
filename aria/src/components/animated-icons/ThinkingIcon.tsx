import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface ThinkingIconProps extends AnimatedIconProps {}

export function ThinkingIcon(props: ThinkingIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="thinking"
            markup={"<circle cx=\"12\" cy=\"12\" r=\"9.5\"/><circle class=\"tn-c ac\" pathLength=\"1\" cx=\"12\" cy=\"12\" r=\"9.5\"/><path class=\"tn-p dr\" pathLength=\"1\" d=\"M10 12a2 2 0 0 1 4 0 4 4 0 0 1-8 0 6 6 0 0 1 12 0\"/><circle class=\"tn-s fa\" cx=\"12\" cy=\"12\" r=\"1.2\"/>"}
        />
    );
}
