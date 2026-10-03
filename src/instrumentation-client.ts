// Runs before the app. Smart TV browsers are often several years old, so we
// polyfill the handful of built-ins our code and dependencies rely on. Each
// import is a no-op on browsers that already have the feature.
import "core-js/actual/array/at";
import "core-js/actual/array/flat";
import "core-js/actual/array/flat-map";
import "core-js/actual/array/find-last";
import "core-js/actual/object/from-entries";
import "core-js/actual/object/has-own";
import "core-js/actual/string/replace-all";
import "core-js/actual/string/at";
import "core-js/actual/promise/all-settled";
import "core-js/actual/promise/any";
import "core-js/actual/global-this";
import "core-js/actual/queue-microtask";
import "core-js/actual/structured-clone";
