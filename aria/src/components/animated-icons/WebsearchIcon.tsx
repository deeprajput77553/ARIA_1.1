import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface WebsearchIconProps extends AnimatedIconProps {}

export function WebsearchIcon(props: WebsearchIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="websearch"
            markup={"<circle class=\"x3-d fa\" cx=\"12\" cy=\"12\" r=\"2\"/><path d=\"M12 6.5a5.5 5.5 0 0 1 5.5 5.5M12 17.5A5.5 5.5 0 0 1 6.5 12\"/><path class=\"x3-a ac\" d=\"M12 2a10 10 0 0 1 10 10\"/><path class=\"x3-b ac\" d=\"M12 22A10 10 0 0 1 2 12\"/>"}
        />
    );
}
