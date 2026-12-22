import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface DeployIconProps extends AnimatedIconProps {}

export function DeployIcon(props: DeployIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="deploy"
            markup={"<path class=\"dp-c\" d=\"M7 17a4.5 4.5 0 0 1-.5-9A6 6 0 0 1 18 9a4 4 0 0 1 0 8z\"/><path class=\"dp-a ac\" d=\"M12 20v-7M9 15.5l3-3 3 3\"/>"}
        />
    );
}
