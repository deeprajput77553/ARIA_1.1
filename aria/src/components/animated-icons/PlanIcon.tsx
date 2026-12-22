import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface PlanIconProps extends AnimatedIconProps {}

export function PlanIcon(props: PlanIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="plan"
            markup={"<path d=\"M4 18h5v-5h5V8h6\"/><circle cx=\"20\" cy=\"8\" r=\"1.8\"/><circle class=\"x4-d fa\" cx=\"4\" cy=\"18\" r=\"2\"/>"}
        />
    );
}
