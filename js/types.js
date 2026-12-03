// V11.8.0: Centralized Type Definitions
// Этот файл не выполняется в рантайме, он нужен только для JSDoc / TS.

/**
 * @typedef {Object} Keypoint
 * @property {string} name
 * @property {number} x
 * @property {number} y
 * @property {number} visibility
 */

/**
 * @typedef {Object} BoxData
 * @property {number} [id] server `Annotation.id`; absent until the box is saved
 * @property {number} x
 * @property {number} y
 * @property {number} w
 * @property {number} h
 * @property {string} label
 * @property {number|null} confidence
 * @property {boolean} frozen
 * @property {string|null} behavior
 * @property {number|null} animal_id
 * @property {Keypoint[]} keypoints
 */

/**
 * @typedef {Object} ImageData
 * @property {number} id
 * @property {string} filename
 * @property {number} width
 * @property {number} height
 * @property {number} annotation_count
 * @property {number|null} min_confidence
 * @property {number|null} avg_confidence
 * @property {number} low_conf_count
 * @property {number[]} tag_ids
 * @property {number|null} video_id
 * @property {number|null} frame_index
 * @property {string|null} created_at
 * @property {number|null} file_size
 * @property {number|null} timestamp_sec
 * @property {string[]} behaviors
 */

/**
 * @typedef {Object} Crop
 * @property {number} padX
 * @property {number} padY
 * @property {number} width
 * @property {number} height
 */

/**
 * @typedef {Object} AppState
 * @property {BoxData[]} boxes
 * @property {number} selectedIndex
 * @property {Set<number>} multiSelected
 * @property {number|null} currentImageId
 * @property {number} zoom
 * @property {number} fit
 * @property {number} effective
 * @property {number} panX
 * @property {number} panY
 * @property {Crop} crop
 */

export {};
