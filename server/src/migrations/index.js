// Every migration, in the order they run (runner.js). A new one goes at the end.
import * as indexes from "./0001-indexes.js";
import * as studySetNames from "./0002-study-set-names.js";
import * as newCollections from "./0003-new-collections.js";
import * as copyProgress from "./0004-copy-progress.js";
import * as copyProgressAgain from "./0005-copy-progress-again.js";
import * as paths from "./0006-paths.js";
import * as stadium from "./0007-stadium.js";
import * as editing from "./0008-editing.js";
import * as editingAgain from "./0009-editing-again.js";
import * as fieldNames from "./0010-field-names.js";
import * as oldFields from "./0011-old-fields.js";

export default [indexes, studySetNames, newCollections, copyProgress, copyProgressAgain, paths, stadium, editing, editingAgain, fieldNames, oldFields];
