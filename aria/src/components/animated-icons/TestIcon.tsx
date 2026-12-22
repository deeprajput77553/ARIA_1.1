import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface TestIconProps extends AnimatedIconProps {}

export function TestIcon(props: TestIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="test"
            markup={"<path d=\"M3 12h18\"/><path class=\"x8-t\" style=\"--d:.35s\" d=\"M8 8v8\"/><path class=\"x8-t\" style=\"--d:.74s\" d=\"M12.5 8v8\"/><path class=\"x8-t\" style=\"--d:1.14s\" d=\"M17 8v8\"/><circle class=\"x8-d fa\" cx=\"4\" cy=\"12\" r=\"2\"/>"}
        />
    );
}
