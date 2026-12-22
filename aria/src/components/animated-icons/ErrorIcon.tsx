import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface ErrorIconProps extends AnimatedIconProps {}

export function ErrorIcon(props: ErrorIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="error"
            markup={"<circle class=\"er-t\" cx=\"12\" cy=\"12\" r=\"9\" style=\"fill:none\"/><path class=\"er-t\" d=\"m9.2 9.2 5.6 5.6M14.8 9.2l-5.6 5.6\"/>"}
        />
    );
}
