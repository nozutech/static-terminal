#import <AppKit/AppKit.h>
#import <objc/runtime.h>
#import <stdio.h>

static IMP orig_nsapp_send = NULL;
static int armed = 0;

static void raise_nsapp_send(id self, SEL _cmd, NSEvent *event) {
    if (armed) {
        armed = 0;
        fprintf(stderr, "inject: raising inside -[NSApplication sendEvent:] type=%ld\n", (long)event.type);
        fflush(stderr);
        [NSException raise:NSInternalInconsistencyException format:@"injected sendEvent exception"];
    }
    ((void (*)(id, SEL, NSEvent *))orig_nsapp_send)(self, _cmd, event);
}

__attribute__((constructor))
static void install(void) {
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(2.0 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
        Class cls = [NSApplication class];
        Method m = class_getInstanceMethod(cls, @selector(sendEvent:));
        orig_nsapp_send = method_getImplementation(m);
        method_setImplementation(m, (IMP)raise_nsapp_send);
        armed = 1;
        fprintf(stderr, "inject: armed NSApplication sendEvent:\n");
        fflush(stderr);
        NSEvent *ev = [NSEvent otherEventWithType:NSEventTypeApplicationDefined
                                         location:NSZeroPoint
                                    modifierFlags:0
                                        timestamp:0
                                     windowNumber:0
                                          context:nil
                                          subtype:0
                                            data1:0
                                            data2:0];
        [NSApp postEvent:ev atStart:NO];
    });
}
