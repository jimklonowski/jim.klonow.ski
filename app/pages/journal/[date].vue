<template>
  <div>
    <JournalHeader
      section="ENTRY"
      :meta="headingLabel"
    >
      <template #actions>
        <!-- Both arrow slots are always there, a missing neighbour shown dimmed, so the arrows
             never move under the pointer: scrubbing back from today used to shift ‹ one slot
             left and put › exactly where ‹ had just been (Jim, 2026-10-21). -->
        <NuxtLink
          v-if="prevEntry"
          :to="`/journal/${prevEntry.date}`"
          class="inline-flex w-4 justify-center text-prose text-faint hover:text-accent tap [--tap-r:0.25rem]"
          aria-label="Previous entry"
        >‹</NuxtLink>
        <span
          v-else
          class="inline-flex w-4 justify-center text-prose text-ghost select-none"
          aria-hidden="true"
        >‹</span>
        <NuxtLink
          v-if="nextEntry"
          :to="`/journal/${nextEntry.date}`"
          class="inline-flex w-4 justify-center text-prose text-faint hover:text-accent tap [--tap-l:0.25rem] [--tap-r:0.25rem]"
          aria-label="Next entry"
        >›</NuxtLink>
        <span
          v-else
          class="inline-flex w-4 justify-center text-prose text-ghost select-none"
          aria-hidden="true"
        >›</span>
        <NuxtLink
          to="/journal/calendar"
          class="tui-btn"
        >
          CALENDAR
        </NuxtLink>
        <button
          v-if="canEdit"
          type="button"
          class="tui-btn tui-btn-accent"
          :disabled="saving || !canSave"
          @click="save"
        >
          {{ saveLabel }}
        </button>
        <span
          v-else
          class="text-label text-faint border border-line-input px-2 py-1.5 uppercase tracking-[0.08em]"
        >read-only</span>
      </template>
    </JournalHeader>
    <JournalNav />

    <!-- A failed list fetch must never present a blank "new entry" whose save would overwrite
         the real row (journal/save is a full-column upsert) — surface it and hold Save. The
         list is client-only, so on a hard load it is still on its way: say so. -->
    <TuiDataState
      :error="entriesError"
      :pending="!listLoaded"
      @retry="refresh"
    />

    <div class="px-4 sm:px-6 py-4 space-y-5">
      <!-- Every editable control sits inside one fieldset: a disabled fieldset disables all of
           its descendant inputs, selects and buttons at once, so a read-only role (friend) can't
           change a value the hidden Save button would never have sent. min-w-0 undoes the UA's
           min-inline-size: min-content, which would otherwise break the grids inside.
           Held shut until the list has loaded too: until then the form is the blank one built
           from nothing, and anything typed into it would be saved over the day's real doses and
           notes (audit #44 item 1). -->
      <fieldset
        :disabled="!canEdit || !listLoaded || leaving"
        class="min-w-0 space-y-5"
        data-day-form
      >
        <!-- Date & vitals -->
        <section>
          <TuiHeader
            label="DATE · VITALS"
            :dashes="12"
          />
          <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 mt-2.5">
            <UFormField
              label="Date"
              :ui="FIELD_UI"
              :help="dateHelp"
            >
              <UInput
                v-model="form.date"
                type="date"
                class="w-full"
              />
            </UFormField>
            <!-- Each vital's caption is its change from the last prior entry that logged that
                 field ("▲ +0.4 vs Oct 25"), live as the value is typed. It sits under the
                 input (the help slot), not beside the label like the Dose field's IU→mg hint:
                 beside a two-word label it wrapped at mid widths and pushed that one input a
                 line below its neighbours (Jim, 2026-10-26). -->
            <UFormField
              label="Weight (lbs)"
              :ui="VITAL_UI"
              :help="vitalHint('weight_lbs', 1)"
            >
              <UInput
                v-model.number="form.weight_lbs"
                type="number"
                step="0.1"
                placeholder="155.0"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="BP Sys"
              :ui="VITAL_UI"
              :help="vitalHint('bp_systolic')"
            >
              <UInput
                v-model.number="form.bp_systolic"
                type="number"
                placeholder="120"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="BP Dia"
              :ui="VITAL_UI"
              :help="vitalHint('bp_diastolic')"
            >
              <UInput
                v-model.number="form.bp_diastolic"
                type="number"
                placeholder="80"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="RHR (bpm)"
              :ui="VITAL_UI"
              :help="vitalHint('rhr')"
            >
              <UInput
                v-model.number="form.rhr"
                type="number"
                placeholder="50"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="HRV (ms)"
              :ui="VITAL_UI"
              :help="vitalHint('hrv')"
            >
              <UInput
                v-model.number="form.hrv"
                type="number"
                placeholder="44"
                class="w-full"
              />
            </UFormField>
          </div>
        </section>

        <!-- Peptides -->
        <section>
          <TuiHeader
            label="PROTOCOL · DOSES"
            :dashes="10"
          >
            <span class="flex items-center gap-3 text-meta">
              <button
                v-if="canEdit && prevDosedEntry"
                type="button"
                class="text-accent hover:text-accent-hover cursor-pointer"
                :title="`Add ${formatDate(prevDosedEntry.date, 'monthDay')}'s doses, sites mirrored — what's typed stays`"
                @click="copyFromPrevious"
              >copy {{ formatDate(prevDosedEntry.date, 'monthDay').toLowerCase() }}</button>
              <button
                v-if="canEdit && dueRows.length"
                type="button"
                class="text-accent hover:text-accent-hover cursor-pointer"
                data-add-due
                :title="`Add what the schedule has due${form.date === editorToday ? ' now' : ' that day'}: ${dueRows.map(d => dueDoseLabel(d, false)).join(', ')} — rows to check, saved with the day`"
                @click="addDue"
              >+ due ({{ dueRows.length }})</button>
              <button
                v-if="canEdit"
                type="button"
                class="text-accent hover:text-accent-hover cursor-pointer"
                @click="addPeptide"
              >+ add</button>
            </span>
          </TuiHeader>

          <div
            v-if="form.peptides.length"
            class="space-y-2 mt-2.5"
          >
            <div
              v-for="(peptide, i) in form.peptides"
              :key="i"
              class="grid grid-cols-12 gap-2 items-end"
            >
              <UFormField
                label="Time"
                class="col-span-4 sm:col-span-2"
                :ui="FIELD_UI"
              >
                <UInput
                  v-model="peptide.time"
                  type="time"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="Compound"
                class="col-span-8 sm:col-span-4"
                :ui="FIELD_UI"
              >
                <UInputMenu
                  v-model="peptide.compound"
                  mode="autocomplete"
                  :items="KNOWN_COMPOUNDS"
                  open-on-click
                  placeholder="MOTS-C"
                  class="w-full"
                  :ui="SELECT_UI"
                  @update:model-value="fillDoseDefaults(peptide, $event)"
                />
              </UFormField>
              <UFormField
                label="Dose"
                class="col-span-4 sm:col-span-2"
                :ui="FIELD_UI"
                :hint="doseHelp(peptide)"
              >
                <UInput
                  v-model.number="peptide.dose"
                  type="number"
                  step="0.1"
                  placeholder="2.5"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="Unit"
                class="col-span-3 sm:col-span-1"
                :ui="FIELD_UI"
              >
                <USelect
                  v-model="peptide.unit"
                  :items="DOSE_UNITS"
                  value-key="value"
                  label-key="label"
                  class="w-full"
                  :ui="SELECT_UI"
                />
              </UFormField>
              <UFormField
                label="Site"
                class="col-span-4 sm:col-span-2"
                :ui="FIELD_UI"
              >
                <USelect
                  v-model="peptide.site"
                  :items="INJECTION_SITES"
                  value-key="value"
                  label-key="label"
                  class="w-full"
                  :ui="SELECT_UI"
                />
              </UFormField>
              <div class="col-span-1 flex items-end pb-2">
                <button
                  v-if="canEdit"
                  type="button"
                  class="text-small text-faint hover:text-danger cursor-pointer tap [--tap-l:0.5rem]"
                  :aria-label="`Remove dose ${i + 1}`"
                  @click="removePeptide(i)"
                >
                  ✕
                </button>
              </div>
            </div>
          </div>
          <p
            v-else
            class="mt-2.5 text-small text-muted"
          >
            No doses logged.<template v-if="canEdit">
              Use + add to record injections.
            </template>
          </p>
        </section>

        <!-- Reconstitutions -->
        <section>
          <TuiHeader
            label="VIAL RECONSTITUTIONS"
            :dashes="6"
          >
            <button
              v-if="canEdit"
              type="button"
              class="text-meta text-accent hover:text-accent-hover cursor-pointer"
              @click="addReconstitution"
            >
              ⚗ add
            </button>
          </TuiHeader>

          <div
            v-if="form.reconstitutions.length"
            class="space-y-2 mt-2.5"
          >
            <div
              v-for="(r, i) in form.reconstitutions"
              :key="i"
              class="grid grid-cols-12 gap-2 items-end"
            >
              <UFormField
                label="Compound"
                class="col-span-6 sm:col-span-3"
                :ui="FIELD_UI"
              >
                <UInputMenu
                  v-model="r.compound"
                  mode="autocomplete"
                  :items="KNOWN_COMPOUNDS"
                  open-on-click
                  placeholder="GHK-Cu"
                  class="w-full"
                  :ui="SELECT_UI"
                />
              </UFormField>
              <UFormField
                label="Vial size"
                class="col-span-3 sm:col-span-2"
                :ui="FIELD_UI"
              >
                <UInput
                  v-model.number="r.vial_amount"
                  type="number"
                  placeholder="50"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="Unit"
                class="col-span-2 sm:col-span-1"
                :ui="FIELD_UI"
              >
                <USelect
                  v-model="r.vial_unit"
                  :items="DOSE_UNITS"
                  value-key="value"
                  label-key="label"
                  class="w-full"
                  :ui="SELECT_UI"
                />
              </UFormField>
              <UFormField
                label="Supplier"
                class="col-span-6 sm:col-span-3"
                :ui="FIELD_UI"
              >
                <UInput
                  v-model="r.supplier"
                  placeholder="EZ Peptides"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="BAC water (mL)"
                class="col-span-5 sm:col-span-2"
                :ui="FIELD_UI"
              >
                <UInput
                  v-model.number="r.bac_water_ml"
                  type="number"
                  step="0.5"
                  placeholder="2"
                  class="w-full"
                />
              </UFormField>
              <div class="col-span-1 flex items-end pb-2">
                <button
                  v-if="canEdit"
                  type="button"
                  class="text-small text-faint hover:text-danger cursor-pointer tap [--tap-l:0.5rem]"
                  :aria-label="`Remove reconstitution ${i + 1}`"
                  @click="removeReconstitution(i)"
                >
                  ✕
                </button>
              </div>
            </div>
          </div>
          <p
            v-else
            class="mt-2.5 text-small text-muted"
          >
            No reconstitutions today.
          </p>
        </section>

        <!-- Food + sodas + water: food takes the left column for both rows, the two drink logs
             stack on the right. Below lg they simply follow one another. -->
        <div class="grid gap-5 lg:grid-cols-2">
          <section class="lg:row-span-2">
            <TuiHeader
              label="FOOD"
              :dashes="20"
            >
              <!-- The day's total, sodas included — "≈ … est." when any figure is the model's,
                   and a floor (the trailing +) while any meal has no figures at all. -->
              <span
                v-if="foodTotals.estimated"
                class="text-meta text-muted"
              >{{ foodEstimated ? '≈ ' : '' }}{{ fmtKcal(foodTotals.kcal) }} kcal · {{ fmtMacros(foodTotals) }}<span class="text-faint">{{ foodEstimated ? ' est.' : '' }}{{ foodTotals.missing.length ? ' +' : '' }}</span></span>
            </TuiHeader>
            <!-- Day order, one column: the three meals always, a snack slot where one was logged
                 or opened with its "+ snack", the legacy single Snack only on days that have one. -->
            <div class="space-y-2.5 mt-2.5">
              <template
                v-for="row in FOOD_ROWS"
                :key="row.key"
              >
                <UFormField
                  v-if="!row.snack || snackOpen(row.key)"
                  :label="row.label"
                  :ui="FIELD_UI"
                >
                  <UInputMenu
                    v-model="form.food[row.key]"
                    mode="autocomplete"
                    :items="mealHistoryBySlot[row.key]"
                    open-on-click
                    :placeholder="row.placeholder"
                    class="w-full"
                    :ui="SELECT_UI"
                    :data-food-slot="row.key"
                  />
                  <template #help>
                    <span class="inline-flex flex-wrap items-baseline gap-x-2.5">
                      <JournalMealEstimate
                        :text="form.food[row.key]"
                        @replace="form.food[row.key] = $event"
                      />
                      <!-- A second snack in the same gap: "beef sticks + apple" is one text whose
                           figures are the parts' sum (shared/utils/nutrition.ts splitParts). -->
                      <button
                        v-if="canEdit && row.snack && form.food[row.key].trim() && !/\+\s*$/.test(form.food[row.key])"
                        type="button"
                        class="text-meta text-ghost hover:text-accent cursor-pointer"
                        :title="`Log another ${row.label.toLowerCase()} in this slot`"
                        @mousedown.prevent
                        @click="addAnother(row.key)"
                      >+ another</button>
                    </span>
                  </template>
                </UFormField>
                <button
                  v-else-if="canEdit && row.key !== 'snack'"
                  type="button"
                  class="block text-meta text-faint hover:text-accent cursor-pointer"
                  @click="openSnack(row.key)"
                >
                  + {{ row.label.toLowerCase() }}
                </button>
              </template>
            </div>
          </section>

          <section>
            <!-- Any drink goes here, not only sodas (shared/utils/drinks.ts): a sports drink stays
                 off the soda count and adds its ounces to the water total. -->
            <TuiHeader
              label="DRINKS"
              :dashes="20"
            >
              <button
                v-if="canEdit"
                type="button"
                class="text-meta text-accent hover:text-accent-hover cursor-pointer"
                @click="addSoda"
              >
                + add
              </button>
            </TuiHeader>

            <div
              v-if="form.sodas.length"
              class="space-y-2 mt-2.5"
            >
              <!-- Two lines a drink (audit #44 item 78): the name has the first to itself — three
                   fields and the ✕ on one line left it a third of a phone's width, "7 Up Shirley
                   Temple" cut off — with, in its label row, what the row will be read as: its
                   kind when it is not a soda, its calories and whose figures those are. The chip
                   opens the drink's label form. The time, the size and the ✕ share the second. -->
              <div
                v-for="(soda, i) in form.sodas"
                :key="i"
                class="grid grid-cols-12 gap-x-2 gap-y-1.5 items-end"
                :class="i ? 'pt-2 border-t border-line-soft' : ''"
                data-drink-row
              >
                <UFormField
                  label="Drink"
                  class="col-span-12"
                  :ui="DRINK_FIELD_UI"
                >
                  <template #hint>
                    <span
                      class="flex flex-wrap items-center justify-end gap-x-2"
                      data-drink-reading
                    >
                      <template v-if="soda.drink?.trim()">
                        <span
                          v-if="!drinkCounting(soda.drink).soda"
                          class="text-nano leading-none px-1 py-0.5 border border-line-soft text-dim uppercase tracking-[0.08em]"
                          :title="drinkCounting(soda.drink).water ? 'Not counted as a soda; its ounces count toward the water goal' : 'Not counted as a soda'"
                          data-drink-kind
                        >{{ drinkCounting(soda.drink).noun }}</span>
                        <JournalDrinkChip
                          :drink="soda.drink"
                          :size="soda.size"
                          :readonly="!canEdit"
                          class="tap [--tap-y:0.5rem]"
                          @open="openDrinkLabel(soda)"
                        />
                      </template>
                      <span
                        v-else
                        class="text-meta text-faint"
                        title="A drink with no name is counted as a soda, with a typical soda's figures"
                      >unnamed = a soda</span>
                    </span>
                  </template>
                  <UInputMenu
                    v-model="soda.drink"
                    mode="autocomplete"
                    :items="DRINK_NAMES"
                    open-on-click
                    placeholder="Dr Pepper"
                    class="w-full"
                    :ui="SELECT_UI"
                  />
                </UFormField>
                <UFormField
                  label="Time"
                  class="col-span-5"
                  :ui="FIELD_UI"
                >
                  <UInput
                    v-model="soda.time"
                    type="time"
                    class="w-full"
                  />
                </UFormField>
                <UFormField
                  label="Size"
                  class="col-span-6"
                  :ui="FIELD_UI"
                >
                  <UInputMenu
                    v-model="soda.size"
                    mode="autocomplete"
                    :items="SODA_SIZES"
                    open-on-click
                    placeholder="12oz can"
                    class="w-full"
                    :ui="SELECT_UI"
                  />
                </UFormField>
                <div class="col-span-1 flex items-end pb-2">
                  <button
                    v-if="canEdit"
                    type="button"
                    class="text-small text-faint hover:text-danger cursor-pointer tap [--tap-l:0.5rem]"
                    :aria-label="`Remove drink ${i + 1}`"
                    @click="removeSoda(i)"
                  >
                    ✕
                  </button>
                </div>
              </div>
            </div>
            <p
              v-else
              class="mt-2.5 text-small text-muted"
            >
              No drinks logged.
            </p>
            <JournalDrinkLabelForm
              v-if="canEdit && drinkLabelFor"
              v-model:open="drinkLabelOpen"
              :drink="drinkLabelFor.drink"
              :size="drinkLabelFor.size"
            />
          </section>

          <section>
            <TuiHeader
              label="WATER"
              :dashes="20"
            >
              <span class="flex items-center gap-3 text-meta">
                <span
                  v-if="waterParts.totalOz"
                  class="text-muted"
                  title="The pours below plus the day's sports drinks"
                  data-water-total
                >{{ waterParts.totalOz }} oz<template v-if="waterDrinkNote"> · {{ waterDrinkNote }}</template></span>
                <button
                  v-if="canEdit"
                  type="button"
                  class="text-accent hover:text-accent-hover cursor-pointer"
                  @click="addWater"
                >+ cup</button>
              </span>
            </TuiHeader>

            <div
              v-if="form.water.length"
              class="space-y-2 mt-2.5"
            >
              <div
                v-for="(w, i) in form.water"
                :key="i"
                class="grid grid-cols-12 gap-2 items-end"
              >
                <UFormField
                  label="Time"
                  class="col-span-4"
                  :ui="FIELD_UI"
                >
                  <UInput
                    v-model="w.time"
                    type="time"
                    class="w-full"
                  />
                </UFormField>
                <UFormField
                  label="Ounces"
                  class="col-span-7"
                  :ui="FIELD_UI"
                >
                  <UInput
                    v-model.number="w.oz"
                    type="number"
                    inputmode="decimal"
                    min="1"
                    :max="WATER_MAX_OZ_PER_ENTRY"
                    step="0.5"
                    class="w-full"
                  />
                </UFormField>
                <div class="col-span-1 flex items-end pb-2">
                  <button
                    v-if="canEdit"
                    type="button"
                    class="text-small text-faint hover:text-danger cursor-pointer tap [--tap-l:0.5rem]"
                    :aria-label="`Remove pour ${i + 1}`"
                    @click="removeWater(i)"
                  >
                    ✕
                  </button>
                </div>
              </div>
            </div>
            <p
              v-else
              class="mt-2.5 text-small text-muted"
            >
              No water logged.
            </p>
          </section>
        </div>
      </fieldset>

      <!-- Progress photos -->
      <section>
        <TuiHeader
          label="PROGRESS PHOTOS"
          :dashes="8"
        >
          <span
            v-if="dayPhotos.length"
            class="text-label text-muted"
          >{{ dayPhotos.length }} on file</span>
        </TuiHeader>

        <!-- Desktop: uploader in a fixed left column, the day's photos beside it, so the
             dropzone doesn't stretch across the whole page. Stacks below lg. -->
        <div
          class="mt-2.5 grid gap-4"
          :class="{ 'lg:grid-cols-[24rem_minmax(0,1fr)]': isOwner }"
        >
          <div
            v-if="isOwner"
            class="min-w-0"
          >
            <!-- Same set + category strips as the photos page, so a photo is filed the same way
                 from either. The set opens on what this day calls for (acne while the
                 isotretinoin course runs). -->
            <TuiTabs
              v-model="set"
              :items="setTabs"
              cols="grid-cols-2"
              class="mb-2"
            />
            <!-- Today only: how old the set the default steered away from is (item 69). -->
            <JournalPhotoSetRecency
              v-if="dateParam === photoToday"
              class="mb-2"
              :photos="photosData ?? []"
              :today="photoToday"
              :default-set="defaultSet"
              :set="set"
              @pick="set = $event"
            />
            <TuiTabs
              v-model="uploadCategory"
              :items="uploadTabs"
              :cols="uploadCols"
            />

            <UFileUpload
              v-model="pendingFile"
              accept="image/*"
              layout="list"
              position="inside"
              icon="i-lucide-camera"
              :label="`Drop a ${photoCategoryLabel(uploadCategory)} photo here`"
              description="or click to browse — date is detected automatically from EXIF"
              class="w-full mt-2.5"
              :ui="{
                base: 'bg-raised border border-dashed border-line-input',
                label: 'text-row text-body',
                description: 'text-meta text-muted'
              }"
            >
              <template #file="{ removeFile }">
                <!-- .stop: this slot renders inside the dropzone, whose own click handler opens
                     the file picker — without it, UPLOAD/CANCEL/date clicks re-open the picker. -->
                <div
                  class="flex items-center gap-4 w-full"
                  @click.stop
                >
                  <!-- Decorative: the date field beside it is the content. -->
                  <img
                    v-if="pendingPreviewUrl"
                    :src="pendingPreviewUrl"
                    alt=""
                    class="w-24 h-24 object-cover border border-line"
                  >
                  <div class="flex-1 space-y-2">
                    <UFormField
                      label="Date"
                      description="Detected from the photo's EXIF data — edit if it's wrong"
                      :ui="FIELD_UI"
                    >
                      <UInput
                        v-model="pendingDate"
                        type="date"
                        class="w-full"
                      />
                    </UFormField>
                    <div class="flex gap-2">
                      <button
                        type="button"
                        class="tui-btn tui-btn-accent"
                        :disabled="photoUploading"
                        @click="confirmUploadPhoto"
                      >
                        {{ photoUploading ? 'UPLOADING…' : '↑ UPLOAD' }}
                      </button>
                      <button
                        type="button"
                        class="tui-btn"
                        @click="removeFile()"
                      >
                        CANCEL
                      </button>
                    </div>
                  </div>
                </div>
              </template>
            </UFileUpload>

            <p
              v-if="photoError"
              class="mt-2 text-small text-danger"
            >
              {{ photoError }}
            </p>
          </div>

          <!-- Contact sheet: one square tile per photo in shooting order, captioned underneath.
               For the owner an empty slot of the set keeps its place as a dashed tile that points
               the uploader at it, so the sheet doubles as "what's still missing today". Photos
               the day has outside the set follow, so nothing on file is ever hidden.
               Tiles are thumbnails, about 7–9rem square at any width: this page is for entering
               the day, and six columns across a wide screen made each photo ~270px and the
               sheet taller than the form above it (Jim, 2026-11-12). The lightbox has the photo. -->
          <div class="min-w-0">
            <div
              v-if="isOwner || dayPhotos.length"
              class="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2.5"
              data-photo-sheet
            >
              <template
                v-for="c in sheetCategories"
                :key="c.value"
              >
                <figure
                  v-for="photo in photosFor(c.value)"
                  :key="photo.id"
                  class="relative group min-w-0"
                >
                  <!-- A button, not a click handler on the image: opening the lightbox has to be
                       reachable by keyboard and announced as an action. -->
                  <button
                    type="button"
                    class="block w-full aspect-square overflow-hidden border border-line-soft hover:border-line-accent transition-colors cursor-zoom-in"
                    :aria-label="`Enlarge the ${c.label} photo`"
                    @click="lightboxPhoto = photo"
                  >
                    <img
                      :src="photo.thumbUrl ?? photo.url"
                      alt=""
                      loading="lazy"
                      class="w-full h-full object-cover"
                      :class="{ '-scale-x-100': photo.frameFlip }"
                    >
                  </button>
                  <button
                    v-if="isOwner"
                    type="button"
                    class="absolute top-1 right-1 px-1 text-meta bg-bg/80 text-faint hover:text-danger tui-row-action cursor-pointer tap [--tap-y:0.375rem] [--tap-l:0.5rem] [--tap-r:0.25rem]"
                    aria-label="Delete photo"
                    @click="deletePhoto(photo.id)"
                  >
                    ✕
                  </button>
                  <figcaption
                    class="mt-1 text-label uppercase tracking-[0.12em] truncate"
                    :class="isOwner && uploadCategory === c.value ? 'text-accent' : 'text-muted'"
                    :title="c.label"
                  >
                    {{ c.label }}
                  </figcaption>
                </figure>

                <figure
                  v-if="isOwner && !photosFor(c.value).length"
                  class="min-w-0"
                >
                  <button
                    type="button"
                    class="w-full aspect-square flex flex-col items-center justify-center gap-1 border border-dashed text-meta transition-colors cursor-pointer"
                    :class="uploadCategory === c.value
                      ? 'border-line-accent text-accent bg-raised'
                      : 'border-line-input text-faint hover:text-muted hover:border-line-accent'"
                    :aria-label="`Upload a ${c.label} photo`"
                    :aria-pressed="uploadCategory === c.value"
                    @click="uploadCategory = c.value"
                  >
                    <UIcon
                      name="i-lucide-plus"
                      class="w-4 h-4"
                    />
                    <span>add</span>
                  </button>
                  <figcaption
                    class="mt-1 text-label uppercase tracking-[0.12em] truncate"
                    :class="uploadCategory === c.value ? 'text-accent' : 'text-faint'"
                  >
                    {{ c.label }}
                  </figcaption>
                </figure>
              </template>
            </div>

            <!-- h-full: fills the row beside the uploader instead of a short box floating at the top. -->
            <UEmpty
              v-if="!isOwner && !dayPhotos.length"
              icon="i-lucide-image-off"
              title="No progress photos"
              description="No progress photos for this day yet."
              class="h-full"
              :ui="{ title: 'text-row text-body', description: 'text-meta text-muted' }"
            />
          </div>
        </div>
      </section>

      <!-- Synced workouts -->
      <section v-if="dayWorkouts.length">
        <TuiHeader
          label="WORKOUTS · SYNCED"
          :dashes="8"
        />
        <div class="mt-2.5">
          <div
            v-for="(w, i) in dayWorkouts"
            :key="w.id"
            class="flex items-baseline justify-between gap-3 px-2 py-1.5 text-row"
            :class="i % 2 ? 'bg-inset' : ''"
            :title="w.sources.length > 1 ? w.sources.join(' + ') : undefined"
          >
            <span class="text-hi">{{ w.workout_type ?? 'Workout' }}</span>
            <span class="text-muted">{{ workoutMeta(w) }}</span>
          </div>
        </div>
      </section>

      <!-- Notes -->
      <section>
        <TuiHeader
          label="NOTES"
          :dashes="20"
        />
        <UTextarea
          v-model="form.notes"
          :disabled="!canEdit || !listLoaded || leaving"
          placeholder="Any observations, how you felt, etc."
          :rows="3"
          class="w-full mt-2.5"
        />
      </section>

      <div
        v-if="canEdit"
        class="flex justify-end gap-2"
      >
        <NuxtLink
          to="/journal"
          class="tui-btn"
        >
          CANCEL
        </NuxtLink>
        <button
          type="button"
          class="tui-btn tui-btn-accent"
          :disabled="saving || !canSave"
          @click="save"
        >
          {{ saveLabel === '✓ SAVE' ? '✓ SAVE ENTRY' : saveLabel }}
        </button>
      </div>
    </div>

    <JournalPhotoLightbox v-model:photo="lightboxPhoto" />
  </div>
</template>

<script setup lang="ts">
import { KNOWN_COMPOUNDS, DOSE_UNITS, INJECTION_SITES, SODA_SIZES, blankEntry, blankSoda, blankWater, canonicalCompound, compoundSpellings, copyDoses, doseDefaults, lastSoda, withoutBlankRows } from '~/data/journal'
import type { PeptideEntry, ReconstitutionEntry, SodaEntry, WaterEntry } from '~/data/journal'
import { newTapId, supersedeMealTaps } from '~/composables/useQuickLogOutbox'
import { WATER_DEFAULT_CUP_OZ, WATER_MAX_OZ_PER_ENTRY, waterSetting } from '#shared/utils/water'
import { DRINK_GROUPS, drinkCounting, hydrationDrinkNote, hydrationOz, hydrationParts } from '#shared/utils/drinks'
import {
  MEAL_SLOTS, MEAL_SLOT_LABELS, MEAL_SLOT_PLACEHOLDERS, dayNutrition, fmtKcal, fmtMacros, isSnackSlot, knownMeals,
  mealHistoryBySlot as mealHistoryBySlotOf, nutritionIsEstimated, resolveMealText, type MealSlot
} from '#shared/utils/nutrition'
import type { DayLogFields } from '#shared/utils/journalMerge'
import type { ProgressPhoto } from '~/composables/usePhotoEntries'
import type { WorkoutEntry } from '#shared/types/journal'
import type { PhotoCategory } from '#shared/utils/photoCategories'
import { PHOTO_CATEGORIES, photoCategoryLabel } from '#shared/utils/photoCategories'

// Shared :ui overrides so every field on this long form reads the same.
// The size is spelled as a length variable, not `text-micro`: the component theme's class merge
// (tailwind-merge) knows nothing of the custom ramp, files `text-micro` under text COLOR, and
// drops it for the `text-faint` beside it — the hint then inherited the field's 14px. Measured
// 2026-10-28; `text-(length:…)` is unambiguous to the merge.
const FIELD_UI = { hint: 'text-(length:--text-micro) text-faint' }
// The vitals' delta caption under the input, in the hint's tone. The Date field keeps the
// default help style: its "already has an entry — saving replaces it" is a warning, not a caption.
const VITAL_UI = { ...FIELD_UI, help: 'text-(length:--text-micro) text-faint whitespace-nowrap' }
// Shared by the USelects and the autocomplete UInputMenus (compound / food / soda) so every
// popover on the form matches. Autocomplete mode keeps whatever is typed as the value and only
// suggests from `items`, so off-list compounds and freeform meals still work.
const SELECT_UI = { item: 'text-small' }
// A drink row's label line also carries the row's reading (kind tag + figures chip), in the hint.
const DRINK_FIELD_UI = { hint: 'min-w-0' }

/** Live "≈ 0.67 mg" hint beside the Dose label for IU compounds with a known mass factor. */
function doseHelp(p: PeptideEntry): string | undefined {
  if (p.unit !== 'iu') return undefined
  return iuEquivalentLabel(p.compound, p.dose) ?? undefined
}

// Day order (shared/utils/nutrition.ts MEAL_SLOTS). `snack` is the legacy single slot: shown
// when a day has one, never offered as a "+ snack" — new snacks say which gap they sit in.
// Derived from the shared slot tables (shared/utils/nutrition.ts) rather than spelled out here —
// the hub's food card lists the same labels and placeholders.
const FOOD_ROWS: Array<{ key: MealSlot, label: string, placeholder: string, snack?: boolean }> = MEAL_SLOTS.map(key => ({
  key,
  label: MEAL_SLOT_LABELS[key],
  placeholder: MEAL_SLOT_PLACEHOLDERS[key],
  snack: isSnackSlot(key) || undefined
}))

// Snack slots that stay visible while empty: the ones opened with "+ snack" this visit, and the
// ones the day loaded with (seeded in buildForm) — a field must not unmount under the cursor the
// moment its text is cleared, and the legacy Snack has no "+ snack" to bring it back.
const openedSnacks = ref<MealSlot[]>([])
// The date openedSnacks belongs to. buildForm keeps the list across a rebuild of the same day —
// the mounted revalidation rebuilds a few hundred ms after render, and resetting the list there
// closed a slot tapped in that window ("the input appears, then disappears") — and starts over
// only when the page moves to another date.
let openedSnacksFor: string | null = null
function snackOpen(slot: MealSlot): boolean {
  return form.food[slot] !== '' || openedSnacks.value.includes(slot)
}
function openSnack(slot: MealSlot) {
  if (!openedSnacks.value.includes(slot)) openedSnacks.value = [...openedSnacks.value, slot]
}

/**
 * "+ another" under a snack: appends " + " to the slot's text and leaves the caret after it.
 * Written through the input itself (focus, native value setter, an `input` event) rather than
 * the model: in autocomplete mode the combobox shows its own search text, and setting the model
 * alone left the field reading the old text, which the next blur wrote back over the model.
 * UInputMenu forwards attrs to its <input>, so the marker sits on the input.
 */
function addAnother(slot: MealSlot) {
  const text = `${form.food[slot].trim()} + `
  const input = document.querySelector<HTMLInputElement>(`input[data-food-slot="${slot}"]`)
  if (!input) {
    form.food[slot] = text
    return
  }
  input.focus()
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.setSelectionRange(text.length, text.length)
}

/** Every slot as '' or its text — the form always holds all keys, the row only the logged ones. */
function blankFood(food?: Partial<Record<MealSlot, string>> | null): Record<MealSlot, string> {
  return Object.fromEntries(MEAL_SLOTS.map(s => [s, food?.[s] ?? ''])) as Record<MealSlot, string>
}

const route = useRoute()
const toast = useToast()

const dateParam = computed(() => route.params.date as string)

// /journal/not-a-date used to open a blank form whose save inserted a garbage-dated row
// (journal/save checks only that `date` is a string). A real calendar day or nothing.
if (!isIsoDate(dateParam.value)) {
  throw createError({ statusCode: 404, statusMessage: 'Not a journal date' })
}

// Must come after dateParam: on the client unhead resolves the title getter synchronously
// during setup, so declaring this above `dateParam` threw a TDZ ReferenceError that aborted
// hydration and left the whole form inert (SSR markup only, no click handlers).
useSeoMeta({ title: () => `Journal · ${dateParam.value}` })

const { data: allEntries, error: entriesError, refresh } = await useJournalEntries()
const { isOwner, canEdit } = await useAuth()
const { data: workoutsData } = await useWorkoutsEntries()
const { data: photosData, refresh: refreshPhotos } = await usePhotoEntries()
const { data: profileData } = await useProfile()
const { index: estimateIndex } = await useMealEstimates()

/** What "+ cup" pre-fills — the tracker's cup size from the profile, or the default. */
const cupOz = computed(() => waterSetting(profileData.value ?? {}, 'cup_oz', WATER_DEFAULT_CUP_OZ))

const dayWorkouts = computed(() => (workoutsData.value ?? []).filter(w => w.date === dateParam.value))

/** "MON 2026-08-24" — the terminal heading form. The day being edited, even while the Date field holds a move. */
const headingLabel = computed(() => {
  if (isNew.value) return 'NEW ENTRY'
  const weekday = new Date(dateParam.value + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short' })
  return `${weekday.toUpperCase()} ${dateParam.value}`
})

function workoutMeta(w: WorkoutEntry) {
  return [
    w.duration_min != null ? `${w.duration_min} min` : null,
    w.calories != null ? `${w.calories} kcal` : null,
    w.avg_hr != null ? `♥ ${w.avg_hr}` : null,
    w.distance_mi != null ? `${w.distance_mi} mi` : null
  ].filter(Boolean).join(' · ')
}

// --- Progress Photos --- (categories: shared/utils/photoCategories.ts)

const dayPhotos = computed(() => (photosData.value ?? []).filter(p => p.date === dateParam.value))
function photosFor(category: PhotoCategory) {
  return dayPhotos.value.filter(p => p.category === category)
}

const { set, defaultSet, categories: setCategories, setTabs } = await usePhotoSet(() => dateParam.value)
const photoToday = useToday()
const uploadTabs = computed(() => setCategories.value.map(c => ({ label: photoCategoryLabel(c), value: c })))
const uploadCols = computed(() => setCategories.value.length > 6 ? 'grid-cols-2 md:grid-cols-4 lg:grid-cols-2' : 'grid-cols-3 md:grid-cols-6 lg:grid-cols-3')
/** The set's slots in shooting order, then any bucket this day has a photo in outside the set. */
const sheetCategories = computed(() => {
  const inSet = new Set<string>(setCategories.value)
  const extra = PHOTO_CATEGORIES.filter(c => !inSet.has(c.value) && photosFor(c.value).length)
  return [...setCategories.value.map(value => ({ value, label: photoCategoryLabel(value) })), ...extra]
})

const uploadCategory = ref<PhotoCategory>(setCategories.value[0]!)
watch(setCategories, (cats) => {
  if (!cats.includes(uploadCategory.value)) uploadCategory.value = cats[0]!
})
const pendingFile = ref<File | null>(null)
const pendingPreviewUrl = ref('')
const pendingDate = ref(dateParam.value)
const photoUploading = ref(false)
const photoError = ref('')

// UFileUpload owns selection/drag-drop via its v-model - react to the file it hands us instead
// of wiring up input/drop events ourselves.
watch(pendingFile, async (file) => {
  if (pendingPreviewUrl.value) {
    URL.revokeObjectURL(pendingPreviewUrl.value)
    pendingPreviewUrl.value = ''
  }
  photoError.value = ''
  if (!file) return

  pendingPreviewUrl.value = URL.createObjectURL(file)
  pendingDate.value = await photoDateOf(file)
})

async function confirmUploadPhoto() {
  if (!pendingFile.value) return
  photoUploading.value = true
  photoError.value = ''
  try {
    await uploadProgressPhoto(pendingFile.value, uploadCategory.value, pendingDate.value)
    pendingFile.value = null
    await refreshPhotos()
    toast.add({ title: 'Photo uploaded', color: 'success', icon: 'i-lucide-check' })
  }
  catch (err: unknown) {
    photoError.value = extractErrorMessage(err, 'Upload failed')
  }
  finally {
    photoUploading.value = false
  }
}

// No catch used to mean a failed delete was an unhandled rejection with nothing on screen.
const { run: runDeletePhoto } = useSaveAction(async (id: number) => {
  const res = await $fetch('/api/journal/photos/delete', { method: 'POST', body: { id } })
  if (lightboxPhoto.value?.id === id) lightboxPhoto.value = null
  await refreshPhotos()
  return res
}, { success: 'Photo deleted', error: 'Delete failed', undo: () => refreshPhotos() })

function deletePhoto(id: number) {
  if (window.confirm('Delete this photo? It can be restored from Tools → Data for 30 days.')) runDeletePhoto(id)
}

const lightboxPhoto = ref<ProgressPhoto | null>(null)

const existingEntry = computed(() =>
  allEntries.value?.find(e => e.date === dateParam.value) ?? null
)

// The journal list is client-only: on a hard load (a reload, the home-screen app's cold start)
// the page renders before it arrives, and until it does nothing here knows what the day holds.
const listLoaded = computed(() => allEntries.value != null)

// "New" only once the list has actually loaded — a failed fetch is unknown, not empty.
const isNew = computed(() => listLoaded.value && !existingEntry.value)

// Saving needs the list: without it we can't tell a genuinely new day from a row we simply
// failed to load, and journal/save would overwrite that row with the blank form. And a real
// date — a cleared date input reads as '' and would be a 400 from the schema.
const canSave = computed(() => !entriesError.value && listLoaded.value && isIsoDate(form.date))

// The Date field moves the day. Saving under a changed date used to be a silent overwrite:
// journal/save upserts on the body's date, so the target day's row was replaced and this one
// left behind with no record of it. Now an existing row is saved under the day it was opened
// from, journal/move renames it in one audited transaction, and the page follows it. A day that
// already holds an entry is replaced only after a confirm, and `replace` goes to the server only
// when the list showed the day occupied — a row that appeared since the page loaded (the Apple
// Health webhook writes today's weight) is a 409 and a toast, not a loss.
const dateMoved = computed(() => form.date !== dateParam.value)
const targetEntry = computed(() => (dateMoved.value ? allEntries.value?.find(e => e.date === form.date) ?? null : null))
const dateHelp = computed(() => {
  if (!dateMoved.value || !isIsoDate(form.date)) return undefined
  if (targetEntry.value) return `${form.date} already has an entry (${entrySummary(targetEntry.value)}) — saving replaces it`
  return isNew.value ? `Saves under ${form.date}` : `Saving moves this entry to ${form.date}`
})

/** "3 doses, weight 169.8, 2 sodas, 84 oz water, notes" — what a day holds, for the replace confirm. */
function entrySummary(e: NonNullable<typeof allEntries.value>[number]): string {
  const n = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
  return [
    e.peptides?.length ? n(e.peptides.length, 'dose') : null,
    e.weight_lbs != null ? `weight ${e.weight_lbs}` : null,
    e.sodas?.length ? n(e.sodas.length, 'drink') : null,
    hydrationOz(e) ? `${hydrationOz(e)} oz water` : null,
    e.notes?.trim() ? 'notes' : null
  ].filter(Boolean).join(', ') || 'vitals only'
}

const prevEntry = computed(() => {
  if (!allEntries.value?.length) return null
  return allEntries.value.filter(e => e.date < dateParam.value).at(-1) ?? null
})

type VitalKey = 'weight_lbs' | 'bp_systolic' | 'bp_diastolic' | 'rhr' | 'hrv'

/**
 * "▲ +0.4 vs Oct 25" / "▼ -3 vs Oct 24" / "● even vs Oct 25" beside a vital's label, live as
 * the value is typed. Compared against the most recent *prior* entry that logged that field —
 * not simply prevEntry, since a passively-imported row (Apple Health writes weight alone) or a
 * food-only day would otherwise blank the hint for every other vital. The date is named so a
 * gap reads as one: "vs Oct 19" says the comparison is a week old, not yesterday's. Same
 * glyphs as the hub's vital tiles; no good/bad colouring here — the hint slot is one tone.
 */
function vitalHint(key: VitalKey, decimals = 0): string | undefined {
  const current = form[key]
  if (typeof current !== 'number' || !Number.isFinite(current)) return undefined
  const prior = allEntries.value?.findLast(e => e.date < dateParam.value && e[key] != null)
  const before = prior?.[key]
  if (prior == null || before == null) return undefined
  const when = new Date(prior.date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  const diff = current - before
  if (Math.abs(diff) < 10 ** -decimals / 2) return `● even vs ${when}`
  const magnitude = decimals ? Math.abs(diff).toFixed(decimals) : Math.round(Math.abs(diff)).toString()
  return `${diff > 0 ? '▲ +' : '▼ -'}${magnitude} vs ${when}`
}

const nextEntry = computed(() => {
  if (!allEntries.value?.length) return null
  return allEntries.value.filter(e => e.date > dateParam.value)[0] ?? null
})

// The last day that actually has doses — the row before this one is often a vitals-only day
// the watch wrote, which left "copy prev" with nothing to copy (audit #43 item 52).
const prevDosedEntry = computed(() =>
  allEntries.value?.filter(e => e.date < dateParam.value && e.peptides?.length).at(-1) ?? null
)

// "+ due": the doses the schedule calls for on the form's day that the form does not hold yet,
// as rows to check (audit #44 item 72, shared/utils/dueDoses.ts) — the schedule's amount, the
// mirror of the last site. Today's get the time now and leave out what is usually taken later
// in the day, as the home chips do; a back-filled day gets each compound's usual time. The
// schedule and the cycles are read only by a session that can edit, and not awaited.
const dueProtocol = canEdit.value ? useProtocol() : null
const dueCycles = canEdit.value ? useCycles() : null
const editorToday = useToday()
const dueRows = computed(() => {
  if (!dueProtocol?.data.value || !dueCycles?.data.value || !allEntries.value) return []
  const onToday = form.date === editorToday.value
  const entries = [...allEntries.value.filter(e => e.date !== form.date), { date: form.date, peptides: form.peptides }].sort((a, b) => a.date.localeCompare(b.date))
  // A back-filled day gets every dose of it — the morning and the evening one; today only the next
  // dose of each compound, whose time is now.
  return duePlan({ rules: effectiveRules(dueCycles.data.value, dueProtocol.rules.value), entries, date: form.date, time: onToday ? localTimeNow() : null, everySlot: !onToday }).due.filter(d => d.now)
})
function addDue() {
  const onToday = form.date === editorToday.value
  for (const d of dueRows.value) {
    form.peptides.push({ time: onToday ? localTimeNow() : d.usualTime ?? '', compound: d.compound, dose: d.dose, unit: d.unit, site: d.site || 'left_glute' })
  }
}

// Sides alternate day to day, so each copied dose lands on the mirror of that day's site
// (left_glute → right_glute); unsided routes copy as-is. Rows already typed stay (copyDoses).
function copyFromPrevious() {
  if (!prevDosedEntry.value?.peptides?.length) return
  form.peptides = copyDoses(form.peptides, prevDosedEntry.value.peptides)
}

// Pooled across all four meal slots (and all days) so an order typed for lunch once
// autocompletes for dinner too, but ranked per slot (this slot's own history first) and with
// every spelling of a meal folded into its most-used one — shared/utils/nutrition.ts.
const mealHistoryBySlot = computed(() => mealHistoryBySlotOf(allEntries.value ?? []))

// The day as this form LOADED it. Sent with the save so the server keeps anything logged
// elsewhere while the form was open (a phone water tap, a hub quick-logged lunch, a webhook
// weight) instead of overwriting it — shared/utils/journalMerge.ts. Re-snapshotted whenever
// the form is rebuilt from the row, which only happens while the form is clean.
const loadedBase = ref<DayLogFields | null>(null)

const form = reactive<{
  date: string
  weight_lbs: number | null
  bp_systolic: number | null
  bp_diastolic: number | null
  rhr: number | null
  hrv: number | null
  peptides: PeptideEntry[]
  reconstitutions: ReconstitutionEntry[]
  food: Record<MealSlot, string>
  sodas: SodaEntry[]
  water: WaterEntry[]
  notes: string
}>(buildForm())

// "Clean" = the form still matches what it was last built from (or saved as). The guard also
// asks before leaving the page, or closing the tab, with unsaved edits.
//
// The mounted revalidation (and any refresh triggered elsewhere) replaces the list a few hundred
// ms after the page renders, which gives `existingEntry` a new identity. Rebuilding
// unconditionally wiped whatever had been typed in that window, so it rebuilds only while clean.
//
// The one exception is the list's FIRST arrival on a hard load. The form standing then was built
// from nothing — blank doses, blank notes, a blank merge base — so it holds no edit worth
// keeping (the fieldset is shut until this moment), and keeping it would let Save write that
// blank over the day's real doses and notes, which the merge does not protect (audit #44 item 1).
const formGuard = useDirtyGuard(() => form)

watch([existingEntry, listLoaded], ([, loaded], [, wasLoaded]) => {
  const firstLoad = loaded && !wasLoaded
  if (formGuard.isDirty.value && !firstLoad) return
  Object.assign(form, buildForm())
  formGuard.markClean()
})

/**
 * The day's nutrition as the form stands — unsaved edits included, since the chips follow the
 * inputs. Nothing is estimated automatically: a meal with no figures shows "enter macros →" on
 * its chip (and an explicit AI option) for the owner.
 */
const foodTotals = computed(() => dayNutrition({ food: form.food, sodas: form.sodas }, estimateIndex.value))
// The drink picker's names (sodas first) and the day's water with its sports drinks counted in.
const DRINK_NAMES = DRINK_GROUPS.flatMap(g => g.names)
const waterParts = computed(() => hydrationParts({ water: form.water, sodas: form.sodas }))
/** "+20 oz sports drink": the part of the WATER header's figure that is not one of its pours. */
const waterDrinkNote = computed(() => hydrationDrinkNote(waterParts.value))

// The label form for a drink row's chip (JournalDrinkChip): the figures of the drink named there.
const drinkLabelFor = ref<{ drink: string, size: string | null } | null>(null)
const drinkLabelOpen = ref(false)
function openDrinkLabel(soda: SodaEntry) {
  if (!soda.drink?.trim()) return
  drinkLabelFor.value = { drink: soda.drink.trim(), size: soda.size ?? null }
  drinkLabelOpen.value = true
}
const foodEstimated = computed(() => nutritionIsEstimated(foodTotals.value))

/** Every meal with figures, for pairing a re-worded entry with the one it means (see resolveMealText). */
const knownMealList = computed(() => knownMeals(allEntries.value ?? [], estimateIndex.value))

function buildForm() {
  const entry = existingEntry.value
  loadedBase.value = {
    weight_lbs: entry?.weight_lbs ?? null,
    bp_systolic: entry?.bp_systolic ?? null,
    bp_diastolic: entry?.bp_diastolic ?? null,
    rhr: entry?.rhr ?? null,
    hrv: entry?.hrv ?? null,
    sodas: (entry?.sodas ?? []).map(s => ({ ...s })),
    water: (entry?.water ?? []).map(w => ({ ...w })),
    food: { ...(entry?.food ?? {}) }
  }
  // The snack fields this day loaded with stay mounted even once cleared (see openedSnacks), and
  // so does one opened with "+ snack" before a same-day rebuild.
  const loaded = FOOD_ROWS.filter(row => row.snack && entry?.food?.[row.key]?.trim()).map(row => row.key)
  const kept = openedSnacksFor === dateParam.value ? openedSnacks.value : []
  openedSnacksFor = dateParam.value
  openedSnacks.value = [...new Set([...loaded, ...kept])]
  if (!entry) {
    const blank = blankEntry(dateParam.value)
    return {
      date: blank.date,
      weight_lbs: blank.weight_lbs ?? null,
      bp_systolic: blank.bp_systolic ?? null,
      bp_diastolic: blank.bp_diastolic ?? null,
      rhr: blank.rhr ?? null,
      hrv: blank.hrv ?? null,
      peptides: [] as PeptideEntry[],
      reconstitutions: [] as ReconstitutionEntry[],
      food: blankFood(),
      sodas: [] as SodaEntry[],
      water: [] as WaterEntry[],
      notes: ''
    }
  }
  return {
    date: entry.date,
    weight_lbs: entry.weight_lbs ?? null,
    bp_systolic: entry.bp_systolic ?? null,
    bp_diastolic: entry.bp_diastolic ?? null,
    rhr: entry.rhr ?? null,
    hrv: entry.hrv ?? null,
    peptides: (entry.peptides ?? []).map(p => ({ ...p })),
    reconstitutions: (entry.reconstitutions ?? []).map(r => ({ ...r })),
    food: blankFood(entry.food),
    sodas: (entry.sodas ?? []).map(s => ({ ...s })),
    water: (entry.water ?? []).map(w => ({ ...w })),
    notes: entry.notes ?? ''
  }
}

/** How each compound is spelled when saved — "hcg" becomes "hCG" (compoundSpellings). */
const compoundSpellingMap = computed(() => compoundSpellings(allEntries.value ?? []))

/**
 * A fresh row takes its amount, unit and site from the compound's last dose (doseDefaults) as
 * soon as the compound is chosen. Only while the dose is still blank: a filled-in row keeps
 * whatever it was given.
 */
function fillDoseDefaults(peptide: PeptideEntry, compound: unknown) {
  if (peptide.dose || typeof compound !== 'string') return
  const last = doseDefaults(allEntries.value ?? [], canonicalCompound(compound, compoundSpellingMap.value), form.date)
  if (!last) return
  peptide.dose = last.dose
  peptide.unit = last.unit
  if (last.site) peptide.site = last.site
}

function addPeptide() {
  form.peptides.push({ time: '', compound: '', dose: 0, unit: 'mg', site: 'left_glute' })
}

function removePeptide(i: number) {
  form.peptides.splice(i, 1)
}

function addReconstitution() {
  form.reconstitutions.push({ compound: '', vial_amount: 0, vial_unit: 'mg', supplier: '', bac_water_ml: 0 })
}

function removeReconstitution(i: number) {
  form.reconstitutions.splice(i, 1)
}

// Opens with the last soda named (today's rows first, then the newest day with one): the
// usual drink in the usual size, time now — a phone shouldn't need both pickers for a repeat.
// A row added here carries its own id, as a quick-add tap does: it is what lets the save merge
// tell "this row, sent a second time" from "another drink just like it" (journalMerge.ts).
function addSoda() {
  form.sodas.push({ ...blankSoda(localTimeNow()), ...(lastSoda(form.sodas, allEntries.value ?? []) ?? {}), id: newTapId() })
}

function removeSoda(i: number) {
  form.sodas.splice(i, 1)
}

function addWater() {
  form.water.push({ ...blankWater(localTimeNow(), cupOz.value), id: newTapId() })
}

function removeWater(i: number) {
  form.water.splice(i, 1)
}

/** The confirm stays with the caller (see useSaveAction): replacing an occupied day is asked here, once. */
function save() {
  const target = targetEntry.value
  if (target && !window.confirm(
    `${form.date} already has an entry (${entrySummary(target)}). Replace it with this one? The replaced day can be restored from Tools → Data.`
  )) return
  runSave()
}

const { run: runSave, pending: saving } = useSaveAction(async () => {
  const from = dateParam.value
  const to = form.date
  // An existing row moves: saved under the day it was opened from, then renamed. A new day is
  // simply written under the date chosen. Either way the page follows the entry.
  const moving = to !== from && existingEntry.value != null
  // A meal typed as a new spelling of one that has figures is saved as that one (same key or a
  // strong match) and the toast below says so; the form shows the saved spelling after refresh.
  // Only a slot this form changed is paired: a meal the day loaded with was saved as typed (or
  // already paired) back then, and saving the day's notes must not rename it (audit #43 item 2).
  const paired: string[] = []
  const loadedFood = loadedBase.value?.food ?? {}
  const food = Object.fromEntries(
    Object.entries(form.food)
      .filter(([, v]) => v.trim() !== '')
      .map(([slot, v]) => {
        if (v.trim() === (loadedFood[slot as MealSlot] ?? '').trim()) return [slot, v.trim()]
        const r = resolveMealText(v, knownMealList.value)
        if (r.changed) paired.push(`${slot}: "${r.text}"`)
        return [slot, r.text]
      })
  )
  // Rows "+ add" opened and nothing filled are not saved (withoutBlankRows).
  const rows = withoutBlankRows(form, (loadedBase.value?.sodas ?? []) as SodaEntry[])
  const payload = {
    ...form,
    date: moving ? from : to,
    // One spelling per compound, or a case variant is a second compound to everything that reads the log.
    peptides: rows.peptides.map(p => ({ ...p, compound: canonicalCompound(p.compound, compoundSpellingMap.value) })),
    reconstitutions: rows.reconstitutions.map(r => ({ ...r, compound: canonicalCompound(r.compound, compoundSpellingMap.value) })),
    sodas: rows.sodas,
    food,
    // A pour row added and never filled (or cleared — v-model.number hands back '') is not a
    // pour; zWaterEntry refuses a missing volume rather than storing a 0 oz tap.
    water: form.water.filter(w => typeof w.oz === 'number' && w.oz > 0),
    // What this form started from, so the server merges rather than overwrites (see loadedBase).
    // Not when a new day is saved over an occupied one the confirm offered to replace: the base
    // describes the day this form opened on, not that one, and merging against it kept the
    // target's vitals, sodas, water and meals while overwriting its doses and notes — half a
    // replace, under a "kept what was logged elsewhere" toast (audit #43 item 11).
    base: !moving && targetEntry.value ? undefined : loadedBase.value ?? undefined
  }
  // The form stays open while the request is out, and on a slow connection it gets typed into.
  // So both things this save leaves behind are taken NOW, as copies of what is being sent: the
  // form's clean baseline, and the merge base for the save after this one. Taken after the
  // answer, they would hold the newer typing too — which then read as saved and was wiped by
  // the rebuild below, or sat in the base as if the row already had it (audit #44 item 3).
  const sent = formGuard.capture()
  const sentBase: DayLogFields = {
    weight_lbs: payload.weight_lbs ?? null,
    bp_systolic: payload.bp_systolic ?? null,
    bp_diastolic: payload.bp_diastolic ?? null,
    rhr: payload.rhr ?? null,
    hrv: payload.hrv ?? null,
    sodas: payload.sodas.map(s => ({ ...s })),
    water: payload.water.map(w => ({ ...w })),
    food: { ...food }
  }
  const saved = await $fetch<{ ok: boolean, date: string, kept: string[] }>('/api/journal/save', { method: 'POST', body: payload })
  // The row now holds what was just sent, so that is what the next save must merge against.
  // The rebuild after the refresh below normally re-reads it from the row — but if that refresh
  // fails, or the move below does, the form stays as it is, and a second save against the OLD
  // base added every drink and pour of this one again (audit #44 item 2).
  loadedBase.value = sentBase
  // A meal still waiting in the outbox for this day (logged on the hub with no network) whose
  // slot this form CHANGED is overruled here: replayed later, it would put the older text back
  // over what was just saved (audit #44 item 79). A slot the form left as it loaded is not named
  // — the form opened with the queued text in it (the list carries the outbox), the server kept
  // its own value for an unchanged slot, and the queued meal still has to be sent.
  const changedSlots = MEAL_SLOTS.filter(slot => (food[slot] ?? '').trim() !== (loadedFood[slot] ?? '').trim())
  supersedeMealTaps(payload.date, Object.fromEntries(changedSlots.map(slot => [slot, food[slot] ?? ''])))
  if (moving) await $fetch('/api/journal/move', { method: 'POST', body: { from, to, replace: targetEntry.value != null } })
  if (paired.length) {
    toast.add({ title: 'Meals matched to ones with figures', description: `Saved as ${paired.join(', ')}. Edit the field if that was wrong.`, color: 'info', icon: 'i-lucide-link' })
  }
  if (saved.kept?.length) {
    toast.add({ title: 'Kept what was logged elsewhere', description: `${saved.kept.join(', ')} had been added while this page was open and ${saved.kept.length === 1 ? 'was' : 'were'} kept.`, color: 'info', icon: 'i-lucide-merge' })
  }
  // What was SENT is now the baseline. If the form still matches it, the refresh below rebuilds
  // from the row; if it was typed into meanwhile it stays dirty, is left as it stands, and Save
  // is live again for the rest.
  formGuard.markClean(sent)
  const unsaved = formGuard.isDirty.value
  // The shell's streak / logged / soda figures come from the scalar summary, not this list.
  await Promise.all([refresh(), refreshNuxtData('overview')])
  // The page follows the entry. That builds a fresh form from the row, which is why the form
  // is shut for the length of such a save (`leaving`) — nothing can be typed that this would drop.
  if (to !== from) await navigateTo(`/journal/${to}`)
  return { moved: moving, to, unsaved }
}, { success: r => `${r.moved ? `Entry moved to ${r.to}` : 'Entry saved'}${r.unsaved ? ' — what you typed since is not saved yet' : ''}` })

// A save under a changed date ends with the page following the entry to its new address, and
// that builds a fresh form from the row. An ordinary save keeps the form open and leaves newer
// typing unsaved-but-intact (see the save above); this one cannot, so the form is held shut
// while it is out rather than accept typing it would then drop (audit #44 item 3).
const leaving = computed(() => saving.value && dateMoved.value)

const saveLabel = computed(() => {
  if (saving.value) return 'SAVING…'
  if (dateMoved.value && isIsoDate(form.date)) return isNew.value ? `✓ SAVE AS ${form.date}` : `✓ MOVE TO ${form.date}`
  return '✓ SAVE'
})
</script>
