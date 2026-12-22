import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface FlowIconProps extends AnimatedIconProps {}

export function FlowIcon(props: FlowIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="flow"
            markup={"<circle class=\"fw-n\" cx=\"4.5\" cy=\"12\" r=\"2\"/><rect class=\"fw-n\" x=\"9\" y=\"8.5\" width=\"6\" height=\"7\" rx=\"2\"/><circle class=\"fw-n\" cx=\"19.5\" cy=\"12\" r=\"2\"/><path d=\"M6.5 12H9M15 12h2.5\"/><circle class=\"fw-p fa\" cx=\"5\" cy=\"12\" r=\"1.2\"/><path class=\"ac\" d=\"M12 3.5v3M12 17.5v3\"/>"}
        />
    );
}
