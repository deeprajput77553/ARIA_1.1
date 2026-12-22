import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface CiteIconProps extends AnimatedIconProps {}

export function CiteIcon(props: CiteIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="cite"
            markup={"<path class=\"sr-q\" d=\"M5 15v-3a4 4 0 0 1 4-4M12 15v-3a4 4 0 0 1 4-4\"/><path class=\"sr-l ac\" d=\"M4 20h13\"/><circle class=\"sr-b fa\" cx=\"19\" cy=\"6\" r=\"2.4\"/>"}
        />
    );
}
