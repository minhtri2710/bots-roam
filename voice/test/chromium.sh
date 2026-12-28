#!/bin/sh
# Chromium ($CHROMIUM) with a fake microphone that says the file $SAID once. A page may sound once it was pressed on, as
# in Chrome on a desktop.
exec "$CHROMIUM" --use-fake-ui-for-media-stream --use-fake-device-for-media-stream \
	--use-file-for-fake-audio-capture="$SAID%noloop" --autoplay-policy=document-user-activation-required --mute-audio "$@"
