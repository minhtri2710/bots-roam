#!/bin/sh
# Chromium ($CHROMIUM) with a fake microphone that says the file $SAID once.
exec "$CHROMIUM" --use-fake-ui-for-media-stream --use-fake-device-for-media-stream \
	--use-file-for-fake-audio-capture="$SAID%noloop" --autoplay-policy=user-gesture-required --mute-audio "$@"
