/* eslint vue/one-component-per-file: "off", vue/require-default-prop: "off" */
import { defineComponent, h } from 'vue'

export const Button = defineComponent({
  inheritAttrs: false,
  props: {
    as: { type: [String, Object], default: 'button' },
    disabled: Boolean,
    icon: String,
    label: String,
  },
  emits: ['click'],
  setup(props, { attrs, emit, slots }) {
    return () =>
      h(
        props.as,
        {
          ...attrs,
          'data-icon': props.icon,
          'data-label': props.label,
          disabled: props.disabled,
          onClick: (event) => emit('click', event),
        },
        props.label ?? slots.default?.(),
      )
  },
})

export const Card = defineComponent({
  setup(_, { attrs, slots }) {
    return () => h('div', attrs, slots.content?.())
  },
})

export const Message = defineComponent({
  setup(_, { attrs, slots }) {
    return () => h('div', attrs, slots.default?.())
  },
})

export const Dialog = defineComponent({
  props: { visible: Boolean, header: String, modal: Boolean, closeOnEscape: Boolean },
  emits: ['update:visible'],
  setup(props, { attrs, slots }) {
    return () =>
      props.visible
        ? h(
            'div',
            { ...attrs, role: 'dialog', 'aria-modal': 'true', 'data-header': props.header },
            slots.default?.(),
          )
        : null
  },
})

export const Select = defineComponent({
  props: { modelValue: [String, Number], options: Array },
  emits: ['update:modelValue'],
  setup(_, { attrs }) {
    return () => h('select', attrs)
  },
})

export const Tag = defineComponent({
  props: { value: String },
  setup(props, { attrs }) {
    return () => h('span', attrs, props.value)
  },
})

export const PurchaseLegalNotice = defineComponent({
  setup() {
    return () => null
  },
})
