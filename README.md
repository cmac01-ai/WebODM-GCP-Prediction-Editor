# GCP Prediction Editor — 0.4.0 — first public release (experimental)

A WebODM plugin for predicting and manually confirming ground control point (GCP) image observations using OpenSfM reconstruction and reference coordinates. Optional fast orientation processing uses a registered NodeODX processing node through PyODX. Only confirmed marks are exported. Original survey coordinates are not altered by the prediction offset.

## Screenshots

### GCP Prediction Editor interface

The interactive editor provides tools for importing surveyed 
control points, managing image observations, confirming pixel 
coordinates and exporting GCP files for WebODM.

![GCP Prediction Editor interface](screenshots/01-editor-interface.png)

### Fast OpenSfM processing with PyODX

Fast orientation processing using PyODX and NodeODX, 
including safe cleanup of temporary processing data.

![PyODX processing](screenshots/02-pyodx-processing.png)

### Progressive GCP and checkpoint prediction

Progressive prediction of ground control points and 
checkpoints on aerial photographs.

This example contains 165 photographs and 10 ground points.
Both GCPs and checkpoints contribute to prediction refinement.

Original ground coordinates have been masked for privacy.

![Progressive GCP prediction](screenshots/03-progressive-prediction.png)

## Installation and testing

This is an independent community plugin, tested by its author on WebODM 4.1.1. It is not an official WebODM product. Back up your 0.3.4 plugin, saved marks, orientation JSON files and any persistent plugin data before replacing it. Install the ZIP through Administration → Plugins → Load Plugin (.zip), activate it and restart WebODM if required. Use WebODM 4.1.1 as the tested baseline; the manifest conservatively requires that version. PyODX 1.5.14 remains pinned as in 0.3.4. The plugin ID is unchanged, so do not install both versions simultaneously in the same instance.

Choose Language → Automatic (WebODM), English or Português (Brasil). Automatic follows the HTML document language, falling back to English. Changing the selection reloads the page after a warning. Save marks JSON before switching. The preference is stored locally in the browser. See TRANSLATING.md to add a language without changing application code.

## Workflow

1. Select a WebODM task with OpenSfM assets, or load `reconstruction.json` and `reference_lla.json` from the same reconstruction on your computer.
2. Alternatively, as a WebODM **superuser**, choose a registered NodeODX node and enter an absolute server-side photo folder. Test the connection, start fast orientation and wait for completion. Load the generated orientation. The plugin sends those server-side photos to the selected processing node. Discard temporary processing only after successful orientation extraction; the local JSON copies remain available. A completed job remains separate from normal WebODM tasks.
3. Select the local photo folder in the browser to view originals. Match names and image dimensions. The local viewer does not upload the selected photos.
4. Import point CSV with columns `id,x,y,z,tipo` (or `type`). Use `GCP` or `CHECK` for type. The included CSV is synthetic. Set the correct EPSG code and vertical offset for your survey; the existing default EPSG:31983 is only an example, not automatic CRS detection.
5. Confirm marks manually. At least three distinct points across two photos and six marks are needed for progressive alignment. Export `gcp_list.txt` or save marks JSON to continue later.

## Limitations

- WGS84 geographic EPSG:4326/4979, WGS84 UTM zones, and selected SIRGAS 2000 UTM zones are supported. SIRGAS 2000 is approximated using a WGS84 ellipsoid; no official datum transformation or geoid conversion is performed.
- Only perspective and brown projection models are implemented. Confirm every predicted observation and verify coordinate system, heights and source JPEG dimensions. Both GCP and CHECK marks intentionally participate in progressive prediction refinement. This is image observation preparation, not the final photogrammetric adjustment. Ground coordinates and classification are preserved; exported CHECK labels retain the existing CHK- convention. In the subsequent photogrammetric processing, configure and verify that checkpoints are excluded from the control adjustment before using them for independent accuracy assessment.
- Server-side paths are accessible only to trusted superusers. The fast processor needs filesystem access to the photo folder. Docker, Linux and remote-node behavior still require integration testing. Viewer and worker image format support differ; JPEG is recommended for this release.
- The existing plugin job recovery is limited: recent active jobs block additional jobs for up to 12 hours without a status update. A server crash during creation can leave a `start.lock` or a crash during removal can leave `discard.lock`. An administrator should inspect jobs and worker state before clearing a stale lock manually. Local orientation files, ZIP archives and logs are retained; configure storage and retention operationally.
- The plugin is experimental; see AUDIT.md for known risks and remaining integration tests.

## Tests

`python -m unittest discover -s tests -v`

`node tests/test_geometry.js`

`node tests/test_i18n.js`

The local tests do not replace integration tests with WebODM and NodeODX.

## License and credits

Copyright (c) 2026 Claudio Capato. Licensed under AGPL-3.0-only; see LICENSE. Source and issue tracker: https://github.com/cmac01-ai/WebODM-GCP-Prediction-Editor. PyODX is a separate BSD-3-Clause dependency, not bundled. Thanks to Piero for guidance on PyODX and publication.

[Português (Brasil)](README.pt-BR.md) | [Translations](TRANSLATING.md) | [Security](SECURITY.md)
