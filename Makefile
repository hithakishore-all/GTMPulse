.PHONY: data demo test video
data:   ## regenerate every seed file (byte-identical)
	python3 data/generate_data.py
demo:   ## rebuild fixtures and the static demo page
	cd app && npm run build:demo
test:
	cd app && npm test
video:  ## re-record the captioned walkthrough (see scripts/video/make_video.sh)
	scripts/video/make_video.sh
